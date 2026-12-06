import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function listJsFiles(relDir) {
  const dir = path.join(ROOT, relDir);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.js'))
    .map((f) => path.join(dir, f));
}

function getImports(filePath) {
  const src = fs.readFileSync(filePath, 'utf8');
  const imports = [];
  const re = /import\s+(?:[\s\S]*?from\s+)?['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    imports.push(m[1]);
  }
  return { src, imports };
}

describe('Acyclic MVC Architecture Boundaries', () => {
  it('shared/models/* has zero fetch/DOM/src/worker dependencies', () => {
    const files = listJsFiles('shared/models');
    expect(files.length).toBeGreaterThanOrEqual(6);

    for (const file of files) {
      const { src, imports } = getImports(file);
      for (const imp of imports) {
        expect(imp).not.toMatch(/\/src\/|\/worker\/|even_hub_sdk/);
      }
      expect(src).not.toMatch(/\bfetch\s*\(/);
      expect(src).not.toMatch(/\b(document|window)\b\./);
    }
  });

  it('src/models/* never imports views, controllers, services, or DOM', () => {
    const files = listJsFiles('src/models');
    expect(files.length).toBeGreaterThanOrEqual(1);

    for (const file of files) {
      const { src, imports } = getImports(file);
      for (const imp of imports) {
        expect(imp).not.toMatch(/\/(views|controllers|services)\//);
        expect(imp).not.toMatch(/even_hub_sdk/);
      }
      expect(src).not.toMatch(/\b(document|window)\b\./);
    }
  });

  it('src/views/* never imports controllers, services, or Even Hub SDK', () => {
    const files = listJsFiles('src/views');
    expect(files.length).toBeGreaterThanOrEqual(3);

    for (const file of files) {
      const { src, imports } = getImports(file);
      for (const imp of imports) {
        expect(imp).not.toMatch(/\/(controllers|services)\//);
        expect(imp).not.toMatch(/even_hub_sdk/);
      }
      expect(src).not.toMatch(/\bfetch\s*\(/);
    }
  });

  it('worker/services/* never imports controllers or src/*', () => {
    const files = listJsFiles('worker/services');
    expect(files.length).toBeGreaterThanOrEqual(1);

    for (const file of files) {
      const { imports } = getImports(file);
      for (const imp of imports) {
        expect(imp).not.toMatch(/\/(controllers|src)\//);
      }
    }
  });
});
