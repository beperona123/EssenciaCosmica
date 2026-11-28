#!/usr/bin/env node
// Before/after table between two benchmark rounds (medians from lighthouse-bench.mjs).
// Usage: node scripts/perf/compare.mjs perf-results/<before>/summary.json perf-results/<after>/summary.json
import { readFileSync } from 'node:fs';

const [beforePath, afterPath] = process.argv.slice(2);
if (!beforePath || !afterPath) throw new Error('usage: compare.mjs <before summary.json> <after summary.json>');
const before = JSON.parse(readFileSync(beforePath, 'utf8'));
const after = JSON.parse(readFileSync(afterPath, 'utf8'));

const METRICS = [
  ['performance', 'Performance', ''],
  ['lcpMs', 'LCP', 'ms'],
  ['fcpMs', 'FCP', 'ms'],
  ['tbtMs', 'TBT', 'ms'],
  ['cls', 'CLS', ''],
  ['speedIndexMs', 'Speed Index', 'ms'],
  ['totalKB', 'Total', 'KB'],
  ['imageKB', 'Images', 'KB'],
  ['scriptKB', 'JS', 'KB'],
  ['fontKB', 'Fonts', 'KB'],
  ['requests', 'Requests', ''],
  ['seo', 'SEO', ''],
];
const fmt = (v, unit) => (v == null ? '-' : unit === '' && v < 1 && v > 0 ? v.toFixed(3) : `${Math.round(v)}${unit ? ` ${unit}` : ''}`);

console.log(`Before: ${before.label} (${before.base}, ${before.at.slice(0, 16)}Z)  After: ${after.label} (${after.base}, ${after.at.slice(0, 16)}Z)\n`);
for (const route of Object.keys(after.routes)) {
  const b = before.routes[route]?.median ?? {};
  const a = after.routes[route].median;
  console.log(`### ${route}\n\n| Metric | Before | After | Change |\n|---|---|---|---|`);
  for (const [key, name, unit] of METRICS) {
    const delta = typeof b[key] === 'number' && typeof a[key] === 'number' && b[key] !== 0 ? `${Math.round(((a[key] - b[key]) / b[key]) * 100)}%` : '-';
    console.log(`| ${name} | ${fmt(b[key], unit)} | ${fmt(a[key], unit)} | ${delta} |`);
  }
  console.log('');
}
