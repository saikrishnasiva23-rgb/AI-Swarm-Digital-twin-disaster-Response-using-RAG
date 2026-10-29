/**
 * Lightweight, high-accuracy Vector & Semantic Keyword Store for RAG Retrieval.
 * Employs Term Frequency - Inverse Document Frequency (TF-IDF) + BM25 keyword matching
 * and cosine similarity for authoritative disaster document retrieval.
 */

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'he',
  'in', 'is', 'it', 'its', 'of', 'on', 'that', 'the', 'to', 'was', 'were', 'will',
  'with', 'what', 'should', 'i', 'do', 'how', 'can', 'my', 'me', 'we', 'our', 'am',
]);

const SYNONYMS = {
  'hurt': ['injured', 'injury', 'bleeding', 'wound'],
  'bleeding': ['injured', 'injury', 'wound', 'blood'],
  'trapped': ['stuck', 'debris', 'rubble', 'collapsed', 'buried'],
  'rubble': ['debris', 'collapsed', 'trapped', 'building'],
  'collapse': ['collapsed', 'rubble', 'debris', 'trapped', 'structural'],
  'blackout': ['power', 'electricity', 'outage'],
  'flooding': ['flood', 'inundation', 'water', 'waterlogging'],
  'inundated': ['flood', 'water', 'waterlogging'],
  'waterlog': ['flood', 'waterlogging', 'drainage'],
  'kids': ['children', 'child'],
  'elderly': ['older', 'seniors', 'vulnerable'],
  'seniors': ['older', 'elderly', 'vulnerable'],
  'disabled': ['mobility', 'wheelchair', 'vulnerable'],
  'unreachable': ['busy', 'network', 'phone', 'helpline'],
  'blocked': ['closed', 'debris', 'submerged', 'route'],
  'detour': ['route', 'alternative', 'safe'],
  'supplies': ['food', 'water', 'rations', 'medicines', 'kit'],
  'ration': ['food', 'supplies'],
  'quake': ['earthquake', 'shaking', 'tremor'],
  'aftershock': ['earthquake', 'shaking', 'tremor'],
  'landslide': ['slope', 'mudflow', 'debris', 'slide', 'embankment'],
  'mudslide': ['landslide', 'slope', 'mudflow'],
  'fire': ['flame', 'smoke', 'burn', 'extinguisher', '101'],
  'burn': ['fire', 'flame', 'cool', 'blister'],
  'boil': ['drinking', 'water', 'purification', 'sanitation'],
  'sanitation': ['drinking', 'water', 'disease', 'hygiene'],
  'purification': ['drinking', 'water', 'boil', 'tablet'],
  'report': ['rescue', 'trapped', 'stranded', 'helpline', '1077'],
  'stranded': ['trapped', 'rescue', 'stuck', 'floodwater'],
  'kit': ['supplies', 'grab', 'bag', 'rations', 'medicines'],
};

function tokenize(text) {
  if (!text || typeof text !== 'string') return [];
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));

  const expanded = [...words];
  words.forEach((w) => {
    if (SYNONYMS[w]) {
      expanded.push(...SYNONYMS[w]);
    }
  });

  return expanded;
}

export class VectorStore {
  constructor() {
    this.documents = []; // array of { id, docTitle, authority, section, page, url, text, terms, norm }
    this.idf = new Map(); // term -> idf weight
    this.totalDocs = 0;
  }

  /**
   * Ingest array of government documents into the vector store.
   * @param {Array} docList
   */
  ingestDocuments(docList) {
    const rawChunks = [];
    docList.forEach((doc) => {
      doc.chunks.forEach((chunk, idx) => {
        const text = chunk.text;
        const terms = tokenize(`${text} ${(chunk.keywords || []).join(' ')} ${doc.title} ${chunk.section}`);
        rawChunks.push({
          id: `${doc.id}-chunk-${idx}`,
          docTitle: doc.title,
          authority: doc.authority,
          section: chunk.section,
          page: chunk.page,
          url: doc.url,
          text: chunk.text,
          terms,
        });
      });
    });

    this.totalDocs = rawChunks.length;
    const docFreq = new Map();

    rawChunks.forEach((c) => {
      const unique = new Set(c.terms);
      unique.forEach((t) => {
        docFreq.set(t, (docFreq.get(t) || 0) + 1);
      });
    });

    // Compute IDF
    this.idf.clear();
    docFreq.forEach((df, term) => {
      // Standard smooth BM25/TF-IDF formula
      this.idf.set(term, Math.log(1 + (this.totalDocs - df + 0.5) / (df + 0.5)));
    });

    // Compute TF-IDF vectors and L2 norms
    this.documents = rawChunks.map((c) => {
      const tf = new Map();
      c.terms.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));

      let normSq = 0;
      const vec = new Map();
      tf.forEach((count, t) => {
        const idfWeight = this.idf.get(t) || 0.1;
        const w = (count / c.terms.length) * idfWeight;
        vec.set(t, w);
        normSq += w * w;
      });

      return {
        ...c,
        vector: vec,
        norm: Math.sqrt(normSq) || 1,
      };
    });
  }

  /**
   * Retrieve top-k relevant document passages for a user query.
   * @param {string} query
   * @param {number} topK
   * @param {number} threshold minimum similarity score
   * @returns {Array<{ chunk: object, score: number }>}
   */
  retrieve(query, topK = 3, threshold = 0.05) {
    const queryTerms = tokenize(query);
    if (queryTerms.length === 0) return [];

    // Query TF-IDF vector
    const qTf = new Map();
    queryTerms.forEach((t) => qTf.set(t, (qTf.get(t) || 0) + 1));

    let qNormSq = 0;
    const qVec = new Map();
    qTf.forEach((count, t) => {
      const idfWeight = this.idf.get(t) || (queryTerms.length === 1 ? 1.0 : 0.2);
      const w = (count / queryTerms.length) * idfWeight;
      qVec.set(t, w);
      qNormSq += w * w;
    });
    const qNorm = Math.sqrt(qNormSq) || 1;

    // Dot product with document vectors
    const scored = this.documents.map((doc) => {
      let dot = 0;
      qVec.forEach((qw, term) => {
        const dw = doc.vector.get(term) || 0;
        dot += qw * dw;
      });

      // Bonus boost if exact keyword match in title or section
      queryTerms.forEach((qt) => {
        if (doc.terms.includes(qt)) {
          dot += 0.08;
        }
      });

      const cosine = dot / (qNorm * doc.norm);
      return {
        chunk: doc,
        rawScore: cosine,
        score: Math.min(1.0, Math.max(0, cosine)),
      };
    });

    scored.sort((a, b) => b.rawScore - a.rawScore);
    const matches = scored.filter((s) => s.score >= threshold);
    if (matches.length > 0) {
      return matches.slice(0, topK);
    }
    // Fallback: If best score has some positive similarity, return top 1 rather than empty
    if (scored.length > 0 && scored[0].score > 0.01) {
      return scored.slice(0, 1);
    }
    return [];
  }
}
