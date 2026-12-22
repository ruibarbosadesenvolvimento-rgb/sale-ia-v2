const fs = require('fs');
const path = require('path');

class ProjectProgressReporter {
  onRunComplete(_contexts, results) {
    const directory = path.join(process.cwd(), '.local-state');
    fs.mkdirSync(directory, { recursive: true });
    const passedFiles = results.testResults.filter(result => Number(result.numFailingTests || 0) === 0 && !result.testExecError && Number(result.numPassingTests || 0) > 0).map(result => path.relative(process.cwd(), result.testFilePath).replaceAll('\\', '/'));
    const failedFiles = results.testResults.filter(result => Number(result.numFailingTests || 0) > 0 || Boolean(result.testExecError) || Number(result.numPassingTests || 0) === 0).map(result => path.relative(process.cwd(), result.testFilePath).replaceAll('\\', '/'));
    const file = path.join(directory, 'progress-evidence.json');
    let existing = {};
    try { existing = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* first recorded run */ }
    existing.tests = { passed: results.numFailedTests === 0 && results.numRuntimeErrorTestSuites === 0 && results.wasInterrupted !== true, passedFiles, failedFiles, completedAt: new Date().toISOString() };
    fs.writeFileSync(file, JSON.stringify(existing, null, 2), { encoding: 'utf8', mode: 0o600 });
  }
}

module.exports = ProjectProgressReporter;
