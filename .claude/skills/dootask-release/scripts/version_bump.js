#!/usr/bin/env node
// 按标准语义化版本（SemVer）计算并写入新版本号到 package.json（version + codeVerson）。
//
// 用法：
//   node version_bump.js --preview
//   node version_bump.js <patch|minor|major|X.Y.Z> [--dry-run]
//
// 基准版本优先取最近一次 `release: v*` 提交里的 package.json（无发布提交时回退到当前 package.json），
// 确保重跑幂等，也不受开发分支临时改版本号或 git 历史整理的影响；codeVerson 恒为上一正式版 + 1。
//
// 项目根相对脚本自身定位（脚本固定在 <root>/.claude/skills/dootask-release/scripts/），与调用时的 cwd 无关。
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../../../..');
const pkgFile = path.join(ROOT, 'package.json');
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

function git(cmd) {
    return execSync(cmd, { cwd: ROOT, maxBuffer: 1024 * 1024 * 10 }).toString().trim();
}

function parseSemver(ver) {
    const m = SEMVER_RE.exec(String(ver || '').trim());
    if (!m) return null;
    return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function compareSemver(a, b) {
    for (let i = 0; i < 3; i += 1) {
        if (a[i] !== b[i]) return a[i] - b[i];
    }
    return 0;
}

function bumpSemver(parts, level) {
    const [major, minor, patch] = parts;
    if (level === 'patch') return `${major}.${minor}.${patch + 1}`;
    if (level === 'minor') return `${major}.${minor + 1}.0`;
    if (level === 'major') return `${major + 1}.0.0`;
    return null;
}

function usageAndExit(message) {
    if (message) console.error(message);
    console.error('用法: node version_bump.js --preview | <patch|minor|major|X.Y.Z> [--dry-run]');
    process.exit(1);
}

const args = process.argv.slice(2);
const preview = args.includes('--preview');
const dryRun = args.includes('--dry-run');
const positional = args.filter((a) => !a.startsWith('--'));
const unknownFlags = args.filter((a) => a.startsWith('--') && a !== '--preview' && a !== '--dry-run');
if (unknownFlags.length > 0) {
    usageAndExit(`未知参数：${unknownFlags.join(', ')}`);
}
if (!preview && positional.length !== 1) {
    usageAndExit('请明确指定档位（patch / minor / major）、目标版本号（如 1.11.0）或 --preview。');
}

const currentPkgText = fs.readFileSync(pkgFile, 'utf8');
const currentPkg = JSON.parse(currentPkgText);

// 以最近一次 `release: v*` 提交作为上一正式发布版本及 changelog 区间下界
let prevReleaseCommit = '';
try {
    prevReleaseCommit = git("git log --grep='^release: v' -n 1 --pretty=format:%H");
} catch (e) { /* ignore */ }

let basePkg = currentPkg;
if (prevReleaseCommit) {
    try {
        basePkg = JSON.parse(git(`git show ${prevReleaseCommit}:package.json`));
    } catch (e) { /* ignore, fallback to currentPkg */ }
}

const prevVersion = String(basePkg.version || '').trim();
const prevParts = parseSemver(prevVersion);
if (!prevParts) {
    console.error(`无法解析上一发布版本号：${prevVersion}`);
    process.exit(1);
}

const prevCodeVersion = Number(basePkg.codeVerson);
if (!Number.isInteger(prevCodeVersion) || prevCodeVersion < 0) {
    console.error(`无法解析上一发布 codeVerson：${basePkg.codeVerson}`);
    process.exit(1);
}

const nextCodeVersion = prevCodeVersion + 1;
const candidates = {
    patch: bumpSemver(prevParts, 'patch'),
    minor: bumpSemver(prevParts, 'minor'),
    major: bumpSemver(prevParts, 'major'),
};
const changelogRange = prevReleaseCommit
    ? `${prevReleaseCommit}..HEAD`
    : '(未找到上一个 release 提交，需人工确定区间)';

if (preview) {
    console.log(JSON.stringify({
        prevVersion,
        prevCodeVersion,
        nextCodeVersion,
        candidates,
        prevReleaseCommit,
        changelogRange,
    }, null, 2));
    process.exit(0);
}

const targetArg = positional[0];
let version = '';
let bumpType = '';
if (targetArg === 'patch' || targetArg === 'minor' || targetArg === 'major') {
    version = candidates[targetArg];
    bumpType = targetArg;
} else if (parseSemver(targetArg)) {
    version = targetArg;
    bumpType = 'explicit';
} else {
    usageAndExit(`非法版本参数：${targetArg}（期望 patch / minor / major 或 X.Y.Z）`);
}

const nextParts = parseSemver(version);
if (compareSemver(nextParts, prevParts) <= 0) {
    console.error(`新版本号 ${version} 必须严格大于上一发布版本 ${prevVersion}`);
    process.exit(1);
}

let existingTag = '';
try {
    existingTag = git(`git tag -l "v${version}"`);
} catch (e) { /* ignore */ }
if (existingTag === `v${version}`) {
    console.error(`标签 v${version} 已存在，请检查版本号`);
    process.exit(1);
}

if (!dryRun) {
    let updated = currentPkgText;
    if (!/"version":\s*".*?"/.test(updated) || !/"codeVerson":\s*\d+/.test(updated)) {
        console.error('package.json 缺少 version 或 codeVerson 字段');
        process.exit(1);
    }
    updated = updated.replace(/"version":\s*".*?"/, `"version": "${version}"`);
    updated = updated.replace(/"codeVerson":\s*\d+/, `"codeVerson": ${nextCodeVersion}`);
    fs.writeFileSync(pkgFile, updated, 'utf8');
}

console.log(JSON.stringify({
    version,
    codeVersion: nextCodeVersion,
    bumpType,
    prevVersion,
    prevCodeVersion,
    prevReleaseCommit,
    changelogRange,
    dryRun,
}, null, 2));
