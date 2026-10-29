/**
 * High-Level RAG Disaster Guidance Assistant.
 * Coordinates document ingestion, similarity retrieval, and Llama generation.
 */
import { GOVERNMENT_DOCUMENTS } from './knowledgeBase.js';
import { VectorStore } from './VectorStore.js';
import { LlamaGenerator } from './LlamaGenerator.js';

export class RAGAssistant {
  constructor() {
    this.vectorStore = new VectorStore();
    this.generator = new LlamaGenerator();
    this.isInitialized = false;

    this.init();
  }

  init() {
    this.vectorStore.ingestDocuments(GOVERNMENT_DOCUMENTS);
    this.isInitialized = true;
    console.info(`[RAG] Ingested ${GOVERNMENT_DOCUMENTS.length} official government publications (${this.vectorStore.totalDocs} indexed chunks).`);
  }

  /**
   * Answer a disaster question with grounded evidence and citations.
   * @param {string} question
   * @param {object} [geographicContext=null] e.g. { locationName, nearbySummary }
   */
  async ask(question, geographicContext = null) {
    if (!this.isInitialized) this.init();

    const retrieved = this.vectorStore.retrieve(question, 3, 0.04);
    const result = await this.generator.generateResponse(question, retrieved, geographicContext);

    return {
      question,
      answer: result.answer,
      citations: result.citations,
      generationMode: result.mode,
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Ingest a custom user-uploaded official document.
   * @param {object} doc { id, title, authority, url, chunks: [{ section, page, text, keywords }] }
   */
  ingestCustomDocument(doc) {
    if (!doc || !doc.title || !Array.isArray(doc.chunks)) {
      throw new Error('Invalid document format for ingestion.');
    }
    const current = [...GOVERNMENT_DOCUMENTS, doc];
    this.vectorStore.ingestDocuments(current);
    return this.vectorStore.totalDocs;
  }
}
