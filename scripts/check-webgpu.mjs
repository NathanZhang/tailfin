#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';

const HELP = `Usage: node check_webgpu.mjs [paths...] [--json] [--strict] [--help]

Static checker for Three.js WebGPU/TSL and Web Audio mechanical invariants.
Defaults to scanning ./src if no paths are given.

Options:
  --json            Emit machine-readable JSON summary
  --strict          Treat warnings (e.g. procedural bumpMap) as errors (exit 1)
  --quiet-warnings  Suppress per-line warning details (still printed in summary count)
  --help            Show this help message`;

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(HELP);
  process.exit(0);
}

const jsonMode = args.includes('--json');
const strictMode = args.includes('--strict');
const quietWarnings = args.includes('--quiet-warnings');
const rawTargets = args.filter((a) => !a.startsWith('-'));
const targets = rawTargets.length > 0 ? rawTargets : ['src'];

const SOURCE_EXTS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts']);
const IGNORE_DIRS = new Set(['node_modules', 'dist', '.git', '.agents']);

function walk(targetPath, out = []) {
  const abs = path.resolve(targetPath);
  if (!fs.existsSync(abs)) return out;
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    if (SOURCE_EXTS.has(path.extname(abs))) out.push(abs);
    return out;
  }
  if (stat.isDirectory()) {
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      if (IGNORE_DIRS.has(entry.name)) continue;
      walk(path.join(abs, entry.name), out);
    }
  }
  return out;
}

function stripComments(source) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < source.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
      out += ch;
      i++;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function lineAt(text, index) {
  let line = 1;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) line++;
  }
  return line;
}

const DEPRECATED_PATTERNS = [
  {
    id: 'three-render-async',
    re: /\.\s*renderAsync\s*\(/g,
    msg: 'renderAsync() is deprecated since Three.js r181; await renderer.init() once then call synchronous renderer.render().',
  },
  {
    id: 'three-compute-async',
    re: /\.\s*computeAsync\s*\(/g,
    msg: 'computeAsync() is deprecated since Three.js r181; await renderer.init() once then call synchronous renderer.compute().',
  },
  {
    id: 'three-has-feature-async',
    re: /\.\s*hasFeatureAsync\s*\(/g,
    msg: 'hasFeatureAsync() is deprecated since Three.js r181; await renderer.init() once then call renderer.hasFeature().',
  },
  {
    id: 'three-post-processing-class',
    re: /\bnew\s+(?:THREE\.)?PostProcessing\s*\(/g,
    msg: 'PostProcessing was renamed to RenderPipeline in Three.js r183.',
  },
  {
    id: 'three-pcf-soft-shadow',
    re: /\bPCFSoftShadowMap\b/g,
    msg: 'PCFSoftShadowMap is removed on WebGPU; use PCFShadowMap with light.shadow.radius.',
  },
  {
    id: 'tsl-timer-legacy',
    re: /\b(?:timerLocal|timerGlobal)\s*\(/g,
    msg: 'timerLocal()/timerGlobal() were removed in Three.js r170; drive shaders from a shared uniform(0) clock.',
  },
  {
    id: 'tsl-storage-object',
    re: /\bstorageObject\s*\(/g,
    msg: 'storageObject() was replaced by instancedArray(count, type) in Three.js r171.',
  },
  {
    id: 'tsl-direction-legacy',
    re: /\b(?:directionToFaceDirection|directionToColor|colorToDirection)\s*\(/g,
    msg: 'Legacy direction/color TSL helpers were renamed in Three.js r185 (negateOnBackSide / packNormalToRGB / unpackRGBToNormal).',
  },
  {
    id: 'webaudio-exp-ramp-zero',
    re: /\.exponentialRampToValueAtTime\s*\(\s*0(?:\.0+)?\s*,/g,
    msg: 'Web Audio exponentialRampToValueAtTime(0, ...) throws RangeError; use a positive floor like 0.0001.',
  },
];

function checkFile(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const code = stripComments(raw);
  const rel = path.relative(process.cwd(), filePath);
  const findings = [];

  const usesThreeOrTsl = /from\s+['"]three(?:\/webgpu|\/tsl)?['"]/.test(code);
  const usesWebAudio = /\b(?:AudioContext|OfflineAudioContext|exponentialRampToValueAtTime)\b/.test(
    code,
  );

  for (const pat of DEPRECATED_PATTERNS) {
    if (pat.id.startsWith('webaudio-') && !usesWebAudio) continue;
    if (!pat.id.startsWith('webaudio-') && !usesThreeOrTsl) continue;
    pat.re.lastIndex = 0;
    let m;
    while ((m = pat.re.exec(code)) !== null) {
      findings.push({
        file: rel,
        line: lineAt(code, m.index),
        severity: 'error',
        rule: pat.id,
        message: pat.msg,
      });
    }
  }

  if (usesThreeOrTsl) {
    const smoothstepRe =
      /\bsmoothstep\s*\(\s*(?:float\s*\(\s*)?(-?\d+(?:\.\d+)?)\s*\)?\s*,\s*(?:float\s*\(\s*)?(-?\d+(?:\.\d+)?)\s*\)?\s*,/g;
    let sm;
    while ((sm = smoothstepRe.exec(code)) !== null) {
      const low = Number(sm[1]);
      const high = Number(sm[2]);
      if (Number.isFinite(low) && Number.isFinite(high) && low >= high) {
        findings.push({
          file: rel,
          line: lineAt(code, sm.index),
          severity: 'error',
          rule: 'wgsl-smoothstep-order',
          message: `smoothstep(${low}, ${high}, ...) has low >= high (WGSL validation error / UB). Swap bounds and invert with .oneMinus().`,
        });
      }
    }

    const pointLightVars = new Set();
    const plDeclRe =
      /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*new\s+(?:THREE\.)?PointLight\s*\(/g;
    let pd;
    while ((pd = plDeclRe.exec(code)) !== null) {
      pointLightVars.add(pd[1]);
    }
    for (const varName of pointLightVars) {
      const castRe = new RegExp(`\\b${varName}\\s*\\.\\s*castShadow\\s*=\\s*true\\b`, 'g');
      let cm;
      while ((cm = castRe.exec(code)) !== null) {
        findings.push({
          file: rel,
          line: lineAt(code, cm.index),
          severity: 'error',
          rule: 'webgpu-pointlight-shadow',
          message: `PointLight "${varName}.castShadow = true" costs 6 cube-face passes/frame in WebGPU; use a directional/spot shadow or unshadowed fill light.`,
        });
      }
    }

    if (/\bbumpMap\b/.test(code) && /from\s+['"]three\/tsl['"]/.test(code)) {
      const bmRe = /\bbumpMap\s*\(/g;
      let bm;
      while ((bm = bmRe.exec(code)) !== null) {
        findings.push({
          file: rel,
          line: lineAt(code, bm.index),
          severity: 'warn',
          rule: 'tsl-procedural-bumpmap',
          message:
            'TSL bumpMap() only perturbs texture UVs and renders flat on procedural world-space height fields; use proceduralBumpNormal (dFdx/dFdy) for procedural bump.',
        });
      }
    }
  }

  return findings;
}

const files = [];
for (const t of targets) walk(t, files);

const allFindings = [];
for (const f of files) {
  allFindings.push(...checkFile(f));
}

const errors = allFindings.filter((f) => f.severity === 'error');
const warnings = allFindings.filter((f) => f.severity === 'warn');
const failed = errors.length > 0 || (strictMode && warnings.length > 0);

if (jsonMode) {
  console.log(
    JSON.stringify(
      {
        checkedFiles: files.length,
        errors: errors.length,
        warnings: warnings.length,
        passed: !failed,
        findings: allFindings,
      },
      null,
      2,
    ),
  );
} else {
  for (const f of allFindings) {
    if (quietWarnings && f.severity === 'warn') continue;
    const tag = f.severity === 'error' ? 'ERROR' : 'WARN ';
    console.log(`[${tag}] ${f.file}:${f.line} (${f.rule}) — ${f.message}`);
  }
  console.log(
    `[check_webgpu] Scanned ${files.length} files: ${errors.length} error(s), ${warnings.length} warning(s).`,
  );
}

process.exit(failed ? 1 : 0);
