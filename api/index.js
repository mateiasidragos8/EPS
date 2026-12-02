// Punctul de intrare pentru Vercel: aplicația Express rulează ca funcție serverless.
// Rutele /api/* și /.well-known/* sunt trimise aici din vercel.json; restul site-ului e servit static din client/dist.
import app from '../server/index.js';

export default app;
