// Localizare: cursuri valutare pentru afișarea prețurilor în alte monede.
import { Router } from 'express';
import { rates } from '../lib/fx.js';

export default function locale() {
  const r = Router();
  r.get('/fx', async (_req, res) => {
    res.set('Cache-Control', 'public, max-age=1800').json(await rates());
  });
  return r;
}
