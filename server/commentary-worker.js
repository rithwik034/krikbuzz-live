import { generateCommentary, isGroundedCommentary } from './ai.js';

export function createCommentaryWorker({ pool, hub, generate = generateCommentary, available = () => !!process.env.GROQ_API_KEY }) {
  let busy = false;
  let retryAfter = 0;
  return async function processCommentary() {
    if (busy || !available() || Date.now() < retryAfter) return;
    busy = true;
    try {
      const { rows } = await pool.query('SELECT b.match_id,b.seq,b.runs,b.wicket,b.legal FROM ball_commentary c JOIN balls b ON b.match_id=c.match_id AND b.seq=c.seq WHERE c.text IS NULL ORDER BY c.created_at,c.match_id,c.seq LIMIT 20');
      for (const row of rows) {
        // A new namespace prevents reuse of older, less strictly checked lines.
        const key = `grounded-v2:${row.runs}:${row.wicket ? 1 : 0}:${row.legal ? 1 : 0}`;
        const cached = await pool.query('SELECT text FROM commentary_templates WHERE template_key=$1', [key]);
        let text = cached.rows[0]?.text;
        if (!text) {
          text = await generate({ runs: row.runs, wicket: row.wicket, legal: row.legal });
          if (!isGroundedCommentary(row, text)) throw new Error('INVALID_COMMENTARY');
          await pool.query('INSERT INTO commentary_templates(template_key,text) VALUES ($1,$2) ON CONFLICT (template_key) DO NOTHING', [key, text]);
        }
        if (!isGroundedCommentary(row, text)) throw new Error('INVALID_COMMENTARY');
        const saved = await pool.query('UPDATE ball_commentary SET text=$1 WHERE match_id=$2 AND seq=$3 AND text IS NULL RETURNING seq', [text, row.match_id, row.seq]);
        if (saved.rowCount) hub.broadcast({ type: 'commentary', matchId: row.match_id, seq: Number(row.seq), text });
      }
    } catch (error) {
      retryAfter = Date.now() + 60000;
      console.error('Commentary generation is temporarily unavailable; retrying later.');
    } finally { busy = false; }
  };
}
