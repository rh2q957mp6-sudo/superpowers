#!/usr/bin/env node
/**
 * Superpowers CLI
 *
 * Usage:
 *   npx superpowers@latest init [--target <dir>]
 *
 * Commands:
 *   init    Install Superpowers for Claude Code (default) or Codex
 */

import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PACKAGE_ROOT = path.resolve(__dirname, '..');

const [, , command, ...rawArgs] = process.argv;

const args = parseArgs(rawArgs);

if (!command || command === '--help' || command === '-h') {
  printUsage();
  process.exit(0);
}

if (command === 'init') {
  runInit(args).catch((err) => {
    console.error('\nError:', err.message);
    process.exit(1);
  });
} else {
  console.error(`Unknown command: ${command}`);
  printUsage();
  process.exit(1);
}

function printUsage() {
  console.log('Superpowers CLI\n');
  console.log('Usage:');
  console.log('  npx superpowers@latest init [options]\n');
  console.log('Options:');
  console.log('  --target <dir>   Installation directory (default: ~/.config/superpowers)');
  console.log('  --help           Show this help message');
}

function parseArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--target' && argv[i + 1]) {
      result.target = argv[++i];
    }
  }
  return result;
}

async function runInit(args) {
  const homeDir = os.homedir();

  // Resolve install target - stable location independent of npx cache
  const rawTarget = args.target || path.join(homeDir, '.config', 'superpowers');
  const installDir = expandHome(rawTarget, homeDir);

  const claudeDir = path.join(homeDir, '.claude');
  const claudeSettingsPath = path.join(claudeDir, 'settings.json');
  const claudeSkillsDir = path.join(claudeDir, 'skills');
  const skillsLinkTarget = path.join(claudeSkillsDir, 'superpowers');

  console.log('Installing Superpowers for Claude Code...\n');

  // --- 1. Copy plugin files to stable install directory ---
  copyDir(PACKAGE_ROOT, installDir, {
    exclude: ['node_modules', '.git', 'bin'],
  });
  console.log(`✓ Plugin files installed to ${installDir}`);

  // --- 2. Link skills into ~/.claude/skills/superpowers ---
  fs.mkdirSync(claudeSkillsDir, { recursive: true });
  const skillsSource = path.join(installDir, 'skills');

  if (fs.existsSync(skillsLinkTarget)) {
    const stat = fs.lstatSync(skillsLinkTarget);
    if (stat.isSymbolicLink()) {
      fs.unlinkSync(skillsLinkTarget);
    } else {
      // Already a real directory - leave it alone and warn
      console.warn(
        `Warning: ${skillsLinkTarget} exists and is not a symlink. Skipping skills link.`
      );
    }
  }

  if (!fs.existsSync(skillsLinkTarget)) {
    fs.symlinkSync(skillsSource, skillsLinkTarget);
    console.log(`✓ Skills linked at ~/.claude/skills/superpowers`);
  }

  // --- 3. Configure SessionStart hook in ~/.claude/settings.json ---
  fs.mkdirSync(claudeDir, { recursive: true });

  let settings = {};
  if (fs.existsSync(claudeSettingsPath)) {
    try {
      settings = JSON.parse(fs.readFileSync(claudeSettingsPath, 'utf8'));
    } catch {
      console.warn(
        `Warning: Could not parse ${claudeSettingsPath}. Creating fresh settings.`
      );
    }
  }

  const hookCommand = `"${path.join(installDir, 'hooks', 'run-hook.cmd')}" session-start`;
  const hookEntry = {
    matcher: 'startup|clear|compact',
    hooks: [
      {
        type: 'command',
        command: hookCommand,
        async: false,
      },
    ],
  };

  if (!settings.hooks) settings.hooks = {};
  if (!Array.isArray(settings.hooks.SessionStart)) settings.hooks.SessionStart = [];

  // Avoid duplicating the hook if already present
  const alreadyConfigured = settings.hooks.SessionStart.some((group) =>
    Array.isArray(group.hooks) &&
    group.hooks.some((h) => h.command === hookCommand)
  );

  if (!alreadyConfigured) {
    settings.hooks.SessionStart.push(hookEntry);
    fs.writeFileSync(claudeSettingsPath, JSON.stringify(settings, null, 2) + '\n');
    console.log(`✓ SessionStart hook configured in ~/.claude/settings.json`);
  } else {
    console.log(`✓ SessionStart hook already configured`);
  }

  console.log('\nSuperpowers is ready!');
  console.log(
    'Start a new Claude Code session and ask: "Tell me about your superpowers"'
  );
}

/**
 * Recursively copy src directory to dest, skipping excluded entries.
 */
function copyDir(src, dest, { exclude = [] } = {}) {
  fs.mkdirSync(dest, { recursive: true });

  for (const entry of fs.readdirSync(src)) {
    if (exclude.includes(entry)) continue;

    const srcPath = path.join(src, entry);
    const destPath = path.join(dest, entry);
    const stat = fs.lstatSync(srcPath);

    if (stat.isDirectory()) {
      copyDir(srcPath, destPath, { exclude });
    } else if (stat.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      // Preserve executable bit for hook scripts
      const mode = stat.mode;
      if (mode & 0o111) {
        fs.chmodSync(destPath, mode);
      }
    }
    // Intentionally skip symlinks in the source to avoid re-linking
  }
}

/**
 * Expand leading ~ to the home directory.
 */
function expandHome(p, homeDir) {
  if (p === '~') return homeDir;
  if (p.startsWith('~/') || p.startsWith('~\\')) {
    return path.join(homeDir, p.slice(2));
  }
  return path.resolve(p);
}
