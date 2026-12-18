#!/usr/bin/env node
/**
 * Repository & build output secret scanner.
 * Usage:
 *   node scripts/secretScan.mjs
 *   node scripts/secretScan.mjs --include-dist
 *
 * Prints ONLY file:line — rule name (never prints matched secret content).
 * Exits with code 1 if any potential secret is found.
 */
import fs from 'node:fs';
import path from 'node:path';

const includeDist = process.argv.includes('--include-dist');
const rootDir = process.cwd();

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'android',
  'ios',
  '.aistudio',
  'coverage',
  'dist-apk',
  'release-apk',
]);
if (!includeDist) {
  IGNORED_DIRS.add('dist');
}

const IGNORED_FILES = new Set([
  'bun.lock',
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  '.env.example',
]);

const TEXT_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.html',
  '.css',
  '.md',
  '.yml',
  '.yaml',
  '.env',
  '.sh',
  '.txt',
  '.xml',
  '.gradle',
  '.properties',
  '.toml',
]);

// Patterns are carefully tuned to avoid false positives on docs, regexes, or variable names.
// This script itself is excluded from matching its own pattern definitions.
const SECRET_PATTERNS = [
  { name: 'Google API Key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { name: 'OpenAI/Anthropic/Stripe Key', regex: /\bsk-(?:proj-|ant-|live-|test-)?[0-9A-Za-z_-]{24,}\b/ },
  { name: 'GitHub Token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{36,}\b|\bgithub_pat_[0-9A-Za-z_]{40,}\b/ },
  { name: 'AWS Access Key ID', regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { name: 'Slack Token', regex: /\bxox[baprs]-[0-9A-Za-z-]{16,}\b/ },
  { name: 'PEM Private Key Block', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/ },
  { name: 'Google OAuth Access Token', regex: /\bya29\.[0-9A-Za-z_-]{30,}\b/ },
  { name: 'Google OAuth Refresh Token', regex: /\b1\/\/0[0-9A-Za-z_-]{30,}\b/ },
  { name: 'Hardcoded Bearer Token', regex: /\bBearer\s+[0-9A-Za-z._~+/=-]{40,}\b/ },
  { name: 'Firebase/Service Account Private Key', regex: /"private_key"\s*:\s*"-----BEGIN / },
];

function isCandidateFile(relPath) {
  const base = path.basename(relPath);
  if (IGNORED_FILES.has(base)) return false;
  if (relPath === path.normalize('scripts/secretScan.mjs')) return false;
  if (base.startsWith('.env') && base !== '.env.example') return true;
  if (base.endsWith('.map')) return false;
  const ext = path.extname(base).toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

function walk(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(rootDir, full);
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      walk(full, out);
    } else if (entry.isFile() && isCandidateFile(rel)) {
      out.push({ full, rel });
    }
  }
  return out;
}

const files = walk(rootDir);
const findings = [];
let scannedFiles = 0;

for (const { full, rel } of files) {
  let stat;
  try {
    stat = fs.statSync(full);
  } catch {
    continue;
  }
  // Skip huge files (> 5 MB)
  if (stat.size > 5 * 1024 * 1024) continue;

  let content;
  try {
    content = fs.readFileSync(full, 'utf8');
  } catch {
    continue;
  }
  if (content.includes('\u0000')) continue;

  scannedFiles += 1;
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.length > 20000) {
      // Minified single-line bundle: test line directly without line splitting overhead
      for (const rule of SECRET_PATTERNS) {
        if (rule.regex.test(line)) {
          findings.push({ file: rel, line: i + 1, rule: rule.name });
        }
      }
      continue;
    }
    for (const rule of SECRET_PATTERNS) {
      if (rule.regex.test(line)) {
        findings.push({ file: rel, line: i + 1, rule: rule.name });
      }
    }
  }
}

if (findings.length > 0) {
  console.error(`Secret scan FAILED (${findings.length} potential match(es) in ${scannedFiles} files):`);
  for (const f of findings) {
    console.error(`  ${f.file}:${f.line} — ${f.rule}`);
  }
  process.exit(1);
}

console.log(`Secret scan passed (${scannedFiles} files checked${includeDist ? ', including dist/' : ''}).`);
