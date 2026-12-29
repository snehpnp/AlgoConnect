import axios from 'axios';
import Groq from 'groq-sdk';

const STOPWORDS = new Set([
  'about', 'above', 'after', 'again', 'against', 'also', 'among', 'another', 'around',
  'because', 'before', 'being', 'below', 'between', 'business', 'company', 'contact',
  'cookie', 'cookies', 'copyright', 'email', 'every', 'facebook', 'follow', 'from',
  'have', 'hello', 'here', 'home', 'homepage', 'https', 'index', 'india', 'information',
  'instagram', 'learn', 'linkedin', 'login', 'more', 'most', 'name', 'news', 'office',
  'other', 'our', 'page', 'pages', 'phone', 'please', 'policy', 'privacy', 'read',
  'reserved', 'rights', 'search', 'service', 'services', 'share', 'should', 'since',
  'site', 'support', 'team', 'terms', 'their', 'there', 'these', 'they', 'this', 'those',
  'through', 'twitter', 'under', 'using', 'website', 'welcome', 'what', 'when', 'where',
  'which', 'while', 'with', 'your', 'youtube',
]);

export interface KeywordExpanderConfig {
  groqApiKey?: string;
  geminiApiKey?: string;
  geminiModel?: string;
  ollamaUrl?: string;
  ollamaModel?: string;
}

const dedupeKeywords = (
  candidates: string[],
  existing?: Set<string>,
  limit = 15
): string[] => {
  const seen = new Set<string>(
    Array.from(existing || []).map((k) => k.trim().toLowerCase()).filter(Boolean)
  );
  const result: string[] = [];
  for (const raw of candidates) {
    const cleaned = String(raw || '')
      .replace(/\s+/g, ' ')
      .replace(/^[\s\-•*\t\n"']+|[\s\-•*\t\n"']+$/g, '');
    const lowered = cleaned.toLowerCase();
    if (!lowered || lowered.length < 3 || lowered.length > 70) continue;
    if (seen.has(lowered)) continue;
    seen.add(lowered);
    result.push(cleaned);
    if (result.length >= limit) break;
  }
  return result;
};

const parseJsonKeywords = (rawText: string): string[] => {
  if (!rawText) return [];
  let text = rawText.trim();
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  }
  try {
    const parsed = JSON.parse(text);
    if (parsed && Array.isArray(parsed.keywords)) {
      return parsed.keywords.map((x: any) => String(x));
    }
    if (Array.isArray(parsed)) {
      return parsed.map((x: any) => String(x));
    }
  } catch {
    // Fallback line extraction
  }
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^[\d.)\-*\s]+/, '').trim())
    .filter((ln) => ln.length >= 3 && ln.length <= 70);
};

export class KeywordExpanderService {
  private groqApiKey: string;
  private geminiApiKey: string;
  private geminiModel: string;
  private ollamaUrl: string;
  private ollamaModel: string;

  constructor(config: KeywordExpanderConfig = {}) {
    this.groqApiKey = (config.groqApiKey || process.env.GROQ_API_KEY || '').trim();
    this.geminiApiKey = (config.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
    this.geminiModel = (config.geminiModel || process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim();
    this.ollamaUrl = (config.ollamaUrl || process.env.OLLAMA_BASE_URL || 'http://localhost:11434').replace(/\/+$/, '');
    this.ollamaModel = (config.ollamaModel || process.env.OLLAMA_MODEL || 'llama3.2').trim();
  }

  private async callGroq(prompt: string): Promise<string[]> {
    if (!this.groqApiKey) return [];
    try {
      const groq = new Groq({ apiKey: this.groqApiKey });
      const completion = await groq.chat.completions.create({
        model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        messages: [
          {
            role: 'system',
            content: 'Respond ONLY with valid JSON: {"keywords": ["query 1", "query 2", ...]}',
          },
          { role: 'user', content: prompt },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.5,
      });
      return parseJsonKeywords(completion.choices?.[0]?.message?.content || '');
    } catch {
      return [];
    }
  }

  private async callGemini(prompt: string): Promise<string[]> {
    if (!this.geminiApiKey) return [];
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.geminiModel)}:generateContent?key=${encodeURIComponent(this.geminiApiKey)}`;
      const resp = await axios.post(
        url,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.5,
          },
        },
        { timeout: 20000 }
      );
      const text = resp.data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      return parseJsonKeywords(text);
    } catch {
      return [];
    }
  }

  private async callOllama(prompt: string): Promise<string[]> {
    try {
      const resp = await axios.post(
        `${this.ollamaUrl}/api/chat`,
        {
          model: this.ollamaModel,
          messages: [
            { role: 'system', content: 'Respond ONLY with valid JSON: {"keywords": ["..."]}' },
            { role: 'user', content: prompt },
          ],
          format: 'json',
          stream: false,
        },
        { timeout: 15000 }
      );
      const content = resp.data?.message?.content || '';
      return parseJsonKeywords(content);
    } catch {
      return [];
    }
  }

  private heuristicExpand(seed: string, count = 14): string[] {
    const base = seed.trim();
    const templates = [
      `${base} company`,
      `${base} agency`,
      `${base} firms`,
      `${base} consultants`,
      `${base} advisory services`,
      `${base} platform`,
      `${base} software solutions`,
      `${base} courses and academy`,
      `${base} brokers`,
      `${base} service providers`,
      `${base} enterprise solutions`,
      `best ${base} companies`,
      `top ${base} startups`,
      `${base} training institute`,
      `${base} managed services`,
    ];
    return templates.slice(0, count);
  }

  private heuristicDiscover(
    seed: string,
    summaries: string[],
    existingKeywords: Set<string>,
    count = 8
  ): string[] {
    const bigrams = new Map<string, number>();
    for (const text of summaries) {
      const tokens = (text.toLowerCase().match(/[a-z]{3,18}/g) || []).filter(
        (t) => !STOPWORDS.has(t)
      );
      for (let i = 0; i < tokens.length - 1; i++) {
        if (tokens[i] === tokens[i + 1]) continue;
        const phrase = `${tokens[i]} ${tokens[i + 1]}`;
        bigrams.set(phrase, (bigrams.get(phrase) || 0) + 1);
      }
    }
    const sorted = Array.from(bigrams.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, count * 3)
      .map(([phrase]) => `${phrase} companies`);

    if (sorted.length < count) {
      sorted.push(
        `${seed} specialists`,
        `${seed} boutique firms`,
        `${seed} B2B solutions`,
        `${seed} vendor directory`,
        `${seed} experts contact`
      );
    }
    return dedupeKeywords(sorted, existingKeywords, count);
  }

  async expandSeed(
    seedKeyword: string,
    provider = 'auto',
    targetCount = 12
  ): Promise<{ keywords: string[]; providerUsed: string }> {
    const seed = seedKeyword.trim();
    const prompt =
      `You are a B2B lead generation strategist.\n` +
      `Given the single seed keyword '${seed}', generate ${targetCount} high-intent search queries and sub-niches ` +
      `that will surface official company websites, service providers, agencies, platforms, firms, or institutes ` +
      `in this industry (so we can find real business contact details like emails, phones, WhatsApp, LinkedIn).\n` +
      `Avoid generic dictionary/Wikipedia queries.\n` +
      `Return JSON with a "keywords" array of strings.`;

    let usedProvider = 'heuristic';
    let rawKeywords: string[] = [];

    if ((provider === 'auto' || provider === 'groq') && this.groqApiKey) {
      rawKeywords = await this.callGroq(prompt);
      if (rawKeywords.length > 0) usedProvider = 'groq';
    }
    if (rawKeywords.length === 0 && (provider === 'auto' || provider === 'gemini') && this.geminiApiKey) {
      rawKeywords = await this.callGemini(prompt);
      if (rawKeywords.length > 0) usedProvider = `gemini (${this.geminiModel})`;
    }
    if (rawKeywords.length === 0 && (provider === 'auto' || provider === 'ollama')) {
      rawKeywords = await this.callOllama(prompt);
      if (rawKeywords.length > 0) usedProvider = `ollama (${this.ollamaModel})`;
    }
    if (rawKeywords.length === 0) {
      rawKeywords = this.heuristicExpand(seed, targetCount);
      usedProvider = 'heuristic';
    }

    const keywords = dedupeKeywords(rawKeywords, new Set([seed.toLowerCase()]), 15);
    return { keywords, providerUsed: usedProvider };
  }

  async discoverFromContext(
    seedKeyword: string,
    recentSummaries: string[],
    existingKeywords: Set<string>,
    provider = 'auto',
    targetCount = 8
  ): Promise<{ keywords: string[]; providerUsed: string }> {
    if (recentSummaries.length === 0) {
      return { keywords: [], providerUsed: 'none' };
    }

    const contextBlob = recentSummaries.slice(0, 12).map((s) => `- ${s.slice(0, 280)}`).join('\n');
    const existingSample = Array.from(existingKeywords).sort().slice(0, 25).join(', ');
    const prompt =
      `We are running an autonomous B2B lead crawler starting from seed '${seedKeyword}'.\n` +
      `Already searched keywords (DO NOT repeat these): ${existingSample}\n\n` +
      `Based on these recently discovered businesses:\n${contextBlob}\n\n` +
      `Generate ${targetCount} NEW, distinct sub-niche search queries to uncover more companies and organizations ` +
      `in adjacent or deeper niches of '${seedKeyword}'.\n` +
      `Return JSON with a "keywords" array of strings.`;

    let usedProvider = 'heuristic';
    let rawKeywords: string[] = [];

    if ((provider === 'auto' || provider === 'groq') && this.groqApiKey) {
      rawKeywords = await this.callGroq(prompt);
      if (rawKeywords.length > 0) usedProvider = 'groq';
    }
    if (rawKeywords.length === 0 && (provider === 'auto' || provider === 'gemini') && this.geminiApiKey) {
      rawKeywords = await this.callGemini(prompt);
      if (rawKeywords.length > 0) usedProvider = `gemini (${this.geminiModel})`;
    }
    if (rawKeywords.length === 0 && (provider === 'auto' || provider === 'ollama')) {
      rawKeywords = await this.callOllama(prompt);
      if (rawKeywords.length > 0) usedProvider = `ollama (${this.ollamaModel})`;
    }
    if (rawKeywords.length === 0) {
      rawKeywords = this.heuristicDiscover(seedKeyword, recentSummaries, existingKeywords, targetCount);
      usedProvider = 'heuristic';
    }

    const keywords = dedupeKeywords(rawKeywords, existingKeywords, targetCount);
    return { keywords, providerUsed: usedProvider };
  }
}
