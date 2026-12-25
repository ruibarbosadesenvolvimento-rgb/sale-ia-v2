const fs = require('fs');
const path = require('path');

class ProjectProgressReporter {
  onRunComplete(_contexts, results) {
    const directory = path.join(process.cwd(), '.local-state');
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, 'progress-evidence.json');
    let existing = {};
    try { existing = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first recorded run */ }
    const previousTests = existing.tests || {};
    const statuses = new Map();
    for (const file of previousTests.passedFiles || []) statuses.set(file, true);
    for (const file of previousTests.failedFiles || []) statuses.set(file, false);
    const fileTimestamps = { ...(previousTests.fileTimestamps || {}) };
    const completedAt = new Date().toISOString();
    for (const result of results.testResults) {
      const file = path.relative(process.cwd(), result.testFilePath).replaceAll('\\', '/');
      const passed = Number(result.numFailingTests || 0) === 0 && !result.testExecError && Number(result.numPassingTests || 0) > 0;
      statuses.set(file, passed);
      fileTimestamps[file] = completedAt;
    }
    const passedFiles = [...statuses].filter(([, passed]) => passed).map(([file]) => file);
    const failedFiles = [...statuses].filter(([, passed]) => !passed).map(([file]) => file);
    existing.tests = { passed: failedFiles.length === 0, passedFiles, failedFiles, fileTimestamps, lastRunPassed: results.numFailedTests === 0 && results.numRuntimeErrorTestSuites === 0 && results.wasInterrupted !== true, completedAt };
    fs.writeFileSync(file, JSON.stringify(existing, null, 2), { encoding: 'utf8', mode: 0o600 });
  }
}

module.exports = ProjectProgressReporter;
