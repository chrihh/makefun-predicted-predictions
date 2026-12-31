// Sandbox entrypoint for predicted-predictions-week-01.
// Copies the bind receipt from the repository root to /output so the
// scorer can read the agent's signed window. The live bot is
// node/bot.mjs; nothing here touches the network or any secret.

import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const repoDir = process.env.MAKEFUN_BOT_DIR ?? '/bot';
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(outDir, { recursive: true });
copyFileSync(join(repoDir, 'PREDICTED.json'), join(outDir, 'PREDICTED.json'));
console.log('bind receipt delivered for predicted-predictions-week-01');
