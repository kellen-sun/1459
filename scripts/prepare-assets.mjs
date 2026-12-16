import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist-public');

fs.rmSync(distDir, { recursive: true, force: true });
fs.mkdirSync(distDir, { recursive: true });

fs.cpSync(path.join(rootDir, 'index.html'), path.join(distDir, 'index.html'));
fs.cpSync(path.join(rootDir, 'src'), path.join(distDir, 'src'), { recursive: true });

console.log(`Prepared Cloudflare static assets in ${distDir}`);
