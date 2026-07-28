import fs from "fs";
import path from "path";

// ---------------------------------------------------------------------------
// 아주 단순한 파일 기반 RAG(검색 증강 생성) 모듈.
// - knowledge/ 폴더의 .md / .txt 문서를 청크로 쪼갠 뒤 TF-IDF 벡터로 색인한다.
// - 외부 임베딩 API 없이(별도 API 키 불필요) 코사인 유사도로 관련 청크를 찾는다.
// - 개인용 지식베이스(수십~수백 개 문서) 규모에 적합하다.
// ---------------------------------------------------------------------------

const KNOWLEDGE_DIR = path.join(process.cwd(), "knowledge");
const CHUNK_SIZE = 800; // 문자 단위
const CHUNK_OVERLAP = 150;
const TOP_K = 4;

export interface Chunk {
  id: string;
  source: string;
  text: string;
  vector: Map<string, number>;
  norm: number;
}

interface Index {
  chunks: Chunk[];
  idf: Map<string, number>;
  mtimeSignature: string;
}

let cachedIndex: Index | null = null;

function tokenize(text: string): string[] {
  // 한글 음절, 영문/숫자 단어를 토큰으로 추출. 대소문자 무시.
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+/gu);
  return matches ?? [];
}

function listKnowledgeFiles(): string[] {
  if (!fs.existsSync(KNOWLEDGE_DIR)) return [];
  return fs
    .readdirSync(KNOWLEDGE_DIR)
    .filter((f) => f.endsWith(".md") || f.endsWith(".txt"))
    .map((f) => path.join(KNOWLEDGE_DIR, f));
}

function chunkText(text: string): string[] {
  const clean = text.replace(/\r\n/g, "\n").trim();
  if (clean.length <= CHUNK_SIZE) return [clean];

  const chunks: string[] = [];
  let start = 0;
  while (start < clean.length) {
    const end = Math.min(start + CHUNK_SIZE, clean.length);
    chunks.push(clean.slice(start, end));
    if (end === clean.length) break;
    start = end - CHUNK_OVERLAP;
  }
  return chunks;
}

function computeSignature(files: string[]): string {
  return files
    .map((f) => `${f}:${fs.statSync(f).mtimeMs}`)
    .sort()
    .join("|");
}

function buildIndex(): Index {
  const files = listKnowledgeFiles();
  const signature = computeSignature(files);

  const rawChunks: { source: string; text: string }[] = [];
  for (const file of files) {
    const content = fs.readFileSync(file, "utf-8");
    const source = path.basename(file);
    for (const chunkStr of chunkText(content)) {
      if (chunkStr.trim().length === 0) continue;
      rawChunks.push({ source, text: chunkStr });
    }
  }

  // 문서 빈도(df) 계산
  const df = new Map<string, number>();
  const tokenizedChunks = rawChunks.map((c) => tokenize(c.text));
  for (const tokens of tokenizedChunks) {
    const seen = new Set(tokens);
    for (const t of seen) df.set(t, (df.get(t) ?? 0) + 1);
  }

  const n = rawChunks.length || 1;
  const idf = new Map<string, number>();
  for (const [term, freq] of df) {
    idf.set(term, Math.log((n + 1) / (freq + 1)) + 1);
  }

  const chunks: Chunk[] = rawChunks.map((c, i) => {
    const tokens = tokenizedChunks[i];
    const tf = new Map<string, number>();
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

    const vector = new Map<string, number>();
    for (const [term, count] of tf) {
      const weight = (count / tokens.length) * (idf.get(term) ?? 0);
      if (weight > 0) vector.set(term, weight);
    }
    let normSq = 0;
    for (const w of vector.values()) normSq += w * w;

    return {
      id: `${c.source}#${i}`,
      source: c.source,
      text: c.text,
      vector,
      norm: Math.sqrt(normSq) || 1,
    };
  });

  return { chunks, idf, mtimeSignature: signature };
}

function getIndex(): Index {
  const files = listKnowledgeFiles();
  const signature = computeSignature(files);
  if (!cachedIndex || cachedIndex.mtimeSignature !== signature) {
    cachedIndex = buildIndex();
  }
  return cachedIndex;
}

function cosineSimilarity(queryVec: Map<string, number>, queryNorm: number, chunk: Chunk): number {
  let dot = 0;
  for (const [term, weight] of queryVec) {
    const cw = chunk.vector.get(term);
    if (cw) dot += weight * cw;
  }
  if (dot === 0) return 0;
  return dot / (queryNorm * chunk.norm);
}

export interface RetrievedChunk {
  source: string;
  text: string;
  score: number;
}

export function retrieveRelevantChunks(query: string, topK = TOP_K): RetrievedChunk[] {
  const index = getIndex();
  if (index.chunks.length === 0) return [];

  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const tf = new Map<string, number>();
  for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1);

  const queryVec = new Map<string, number>();
  for (const [term, count] of tf) {
    const weight = (count / tokens.length) * (index.idf.get(term) ?? 0);
    if (weight > 0) queryVec.set(term, weight);
  }
  let normSq = 0;
  for (const w of queryVec.values()) normSq += w * w;
  const queryNorm = Math.sqrt(normSq) || 1;

  const scored = index.chunks
    .map((chunk) => ({ chunk, score: cosineSimilarity(queryVec, queryNorm, chunk) }))
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);

  return scored.map((s) => ({ source: s.chunk.source, text: s.chunk.text, score: s.score }));
}

export function hasKnowledgeBase(): boolean {
  return listKnowledgeFiles().length > 0;
}
