import Anthropic from "@anthropic-ai/sdk";
import { retrieveRelevantChunks, hasKnowledgeBase } from "@/lib/rag";

export const runtime = "nodejs"; // knowledge/ 폴더를 fs로 읽어야 하므로 Edge 런타임 불가

const MODEL = process.env.CHAT_MODEL || "claude-opus-5";
const MAX_HISTORY_MESSAGES = 20; // 컨텍스트 폭주 방지

const BASE_SYSTEM_PROMPT = `당신은 사용자 전용 개인 AI 비서입니다. 사용자의 문서와 지식을 근거로 정확하고 신뢰할 수 있는 답변을 제공하는 것이 목표입니다.

원칙:
- 아래 "참고 자료"에 질문과 관련된 내용이 있으면 반드시 그 내용을 근거로 답하고, 자료에 없는 내용을 지어내지 마세요.
- 참고 자료로 답할 수 없는 질문은 일반 지식으로 답하되, "지식베이스에는 없는 내용이며 일반적으로는..." 과 같이 출처를 구분해서 답하세요.
- 답변은 간결하고 명확하게. 불필요한 서론 없이 핵심부터 말하세요.
- 한국어로 답변하세요 (사용자가 다른 언어로 질문하지 않는 한).`;

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

function buildSystemPrompt(userQuery: string): string {
  if (!hasKnowledgeBase()) return BASE_SYSTEM_PROMPT;

  const chunks = retrieveRelevantChunks(userQuery);
  if (chunks.length === 0) {
    return `${BASE_SYSTEM_PROMPT}\n\n(현재 질문과 관련된 참고 자료를 지식베이스에서 찾지 못했습니다. 일반 지식으로 답변하고 그 사실을 알려주세요.)`;
  }

  const context = chunks
    .map((c, i) => `[자료 ${i + 1} · 출처: ${c.source}]\n${c.text}`)
    .join("\n\n---\n\n");

  return `${BASE_SYSTEM_PROMPT}\n\n# 참고 자료\n${context}`;
}

export async function POST(req: Request) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return new Response(
      JSON.stringify({ error: "ANTHROPIC_API_KEY가 설정되지 않았습니다." }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  let body: { messages?: ChatMessage[] };
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "잘못된 요청 본문입니다." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const messages = (body.messages ?? []).filter(
    (m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string",
  );
  if (messages.length === 0) {
    return new Response(JSON.stringify({ error: "messages가 비어 있습니다." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const trimmedHistory = messages.slice(-MAX_HISTORY_MESSAGES);
  const lastUserMessage = [...messages].reverse().find((m) => m.role === "user");
  const systemPrompt = buildSystemPrompt(lastUserMessage?.content ?? "");

  const client = new Anthropic({ apiKey });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const anthropicStream = client.messages.stream({
          model: MODEL,
          max_tokens: 4096,
          system: systemPrompt,
          messages: trimmedHistory.map((m) => ({ role: m.role, content: m.content })),
        });

        anthropicStream.on("text", (delta) => {
          controller.enqueue(encoder.encode(delta));
        });

        await anthropicStream.finalMessage();
        controller.close();
      } catch (err) {
        const message = err instanceof Error ? err.message : "알 수 없는 오류가 발생했습니다.";
        controller.enqueue(encoder.encode(`\n\n[오류: ${message}]`));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache",
    },
  });
}
