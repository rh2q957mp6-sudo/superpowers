#!/usr/bin/env node
/**
 * npx superpowers@latest init
 *
 * Installs Superpowers for Claude Code, Codex, and/or OpenCode
 * by cloning the repository to ~/.config/superpowers and wiring
 * up skills symlinks and hooks for each detected platform.
 *
 * Zero third-party dependencies — pure Node.js built-ins only.
 */

import { spawnSync } from 'child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'fs';
import { homedir, platform } from 'os';
import { join } from 'path';

const HOME       = homedir();
const IS_WINDOWS = platform() === 'win32';
const REPO_URL   = 'https://github.com/obra/superpowers.git';
const INSTALL_DIR = join(HOME, '.config', 'superpowers');

// ---------------------------------------------------------------------------
// Logging helpers
// ---------------------------------------------------------------------------

function log(msg = '')  { console.log(msg); }
function info(msg)      { console.log(`  ${msg}`); }
function warn(msg)      { console.warn(`  Warning: ${msg}`); }
function die(msg)       { console.error(`Error: ${msg}`); process.exit(1); }

// ---------------------------------------------------------------------------
// Git helpers
// ---------------------------------------------------------------------------

function hasGit() {
  return spawnSync('git', ['--version'], { stdio: 'ignore' }).status === 0;
}

function git(...args) {
  const result = spawnSync('git', args, { stdio: 'inherit' });
  return result.status === 0;
}

// ---------------------------------------------------------------------------
// Install / update the base clone
// ---------------------------------------------------------------------------

function installOrUpdate() {
  if (!hasGit()) {
    die('git is required but not found. Please install git and try again.');
  }

  if (existsSync(INSTALL_DIR)) {
    log(`Updating superpowers at ${INSTALL_DIR} ...`);
    if (!git('-C', INSTALL_DIR, 'pull')) {
      warn('git pull failed — continuing with existing installation.');
    }
  } else {
    log(`Cloning superpowers to ${INSTALL_DIR} ...`);
    mkdirSync(join(HOME, '.config'), { recursive: true });
    if (!git('clone', REPO_URL, INSTALL_DIR)) {
      die('Failed to clone the superpowers repository.');
    }
  }
}

// ---------------------------------------------------------------------------
// Symlink helper (cross-platform)
// ---------------------------------------------------------------------------

function linkDir(src, dest) {
  if (existsSync(dest)) {
    info(`Already linked: ${dest}`);
    return;
  }
  if (IS_WINDOWS) {
    const result = spawnSync('cmd', ['/c', 'mklink', '/J', dest, src], {
      stdio: 'inherit',
    });
    if (result.status !== 0) {
      warn(`Could not create junction ${dest} -> ${src}`);
      return;
    }
  } else {
    symlinkSync(src, dest);
  }
  info(`Linked: ${dest} -> ${src}`);
}

// ---------------------------------------------------------------------------
// JSON helpers
// ---------------------------------------------------------------------------

function readJSON(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJSON(file, data) {
  writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

// ---------------------------------------------------------------------------
// Claude Code
// ---------------------------------------------------------------------------

function detectClaudeCode() {
  return existsSync(join(HOME, '.claude'));
}

function setupClaudeCode() {
  const claudeDir      = join(HOME, '.claude');
  const skillsDir      = join(claudeDir, 'skills');
  const settingsFile   = join(claudeDir, 'settings.json');
  const skillsLink     = join(skillsDir, 'superpowers');
  const skillsSource   = join(INSTALL_DIR, 'skills');
  const hookScript     = join(INSTALL_DIR, 'hooks', 'run-hook.cmd');

  mkdirSync(skillsDir, { recursive: true });
  linkDir(skillsSource, skillsLink);

  // Add SessionStart hook to settings.json
  let settings = readJSON(settingsFile) ?? {};
  settings.hooks = settings.hooks ?? {};
  settings.hooks.SessionStart = settings.hooks.SessionStart ?? [];

  const hookCommand = `"${hookScript}" session-start`;
  const alreadyPresent = settings.hooks.SessionStart.some(
    (entry) =>
      Array.isArray(entry.hooks) &&
      entry.hooks.some(
        (h) => typeof h.command === 'string' && h.command.includes('superpowers'),
      ),
  );

  if (alreadyPresent) {
    info('SessionStart hook already configured.');
  } else {
    settings.hooks.SessionStart.push({
      matcher: 'startup|clear|compact',
      hooks: [{ type: 'command', command: hookCommand, async: false }],
    });
    mkdirSync(claudeDir, { recursive: true });
    writeJSON(settingsFile, settings);
    info(`SessionStart hook added to ${settingsFile}`);
  }

  info('Restart Claude Code to activate Superpowers.');
}

// ---------------------------------------------------------------------------
// Codex
// ---------------------------------------------------------------------------

function detectCodex() {
  return existsSync(join(HOME, '.codex'));
}

function setupCodex() {
  const agentsSkillsDir = join(HOME, '.agents', 'skills');
  const skillsLink      = join(agentsSkillsDir, 'superpowers');
  const skillsSource    = join(INSTALL_DIR, 'skills');

  mkdirSync(agentsSkillsDir, { recursive: true });
  linkDir(skillsSource, skillsLink);

  info('Restart Codex to activate Superpowers.');
}

// ---------------------------------------------------------------------------
// OpenCode
// ---------------------------------------------------------------------------

function detectOpenCode() {
  return (
    existsSync(join(HOME, '.config', 'opencode', 'opencode.json')) ||
    existsSync(join(HOME, '.opencode.json'))
  );
}

function setupOpenCode() {
  const configDir    = join(HOME, '.config', 'opencode');
  const configFile   = join(configDir, 'opencode.json');
  const pluginEntry  = 'superpowers@git+https://github.com/obra/superpowers.git';

  mkdirSync(configDir, { recursive: true });
  let config = readJSON(configFile) ?? {};
  config.plugin = config.plugin ?? [];

  if (config.plugin.includes(pluginEntry)) {
    info('OpenCode plugin already configured.');
  } else {
    config.plugin.push(pluginEntry);
    writeJSON(configFile, config);
    info(`Plugin entry added to ${configFile}`);
  }

  info('Restart OpenCode to activate Superpowers.');
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function main() {
  const cmd = process.argv[2];

  if (cmd !== 'init') {
    log('Usage: npx superpowers@latest init');
    log('');
    log('  Installs Superpowers for Claude Code, Codex, and/or OpenCode.');
    process.exit(cmd === undefined || cmd === '--help' || cmd === '-h' ? 0 : 1);
  }

  log('Superpowers installer');
  log('=====================');
  log('');

  installOrUpdate();
  log('');

  let installed = false;

  if (detectClaudeCode()) {
    log('Claude Code detected:');
    setupClaudeCode();
    installed = true;
    log('');
  }

  if (detectCodex()) {
    log('Codex detected:');
    setupCodex();
    installed = true;
    log('');
  }

  if (detectOpenCode()) {
    log('OpenCode detected:');
    setupOpenCode();
    installed = true;
    log('');
  }

  if (!installed) {
    log('No supported platforms detected.');
    log('');
    log('Superpowers was cloned to:');
    log(`  ${INSTALL_DIR}`);
    log('');
    log('Supported platforms (at least one config dir must exist):');
    log('  Claude Code  ~/.claude/');
    log('  Codex        ~/.codex/');
    log('  OpenCode     ~/.config/opencode/ or ~/.opencode.json');
    log('');
    log('See https://github.com/obra/superpowers for manual setup instructions.');
  } else {
    log('Superpowers is ready. Start a new session to activate your superpowers.');
  }
}

main();
