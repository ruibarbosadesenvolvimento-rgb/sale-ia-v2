import { calculateProjectProgress } from '../src/services/projectProgressService';

describe('Project progress scoring', () => {
  const spec = {
    id: 'example', name: 'Example', implementation: ['src/app.ts'], tests: [/projectProgressService\.test/i], env: ['NO_SUCH_PROGRESS_ENV'], model: 'Lead',
  };

  it('does not mark tests, configuration, or homologation complete without evidence', () => {
    const result = calculateProjectProgress({ specs: [spec], evidence: {}, adminConfigured: false, dbAvailable: false, serverAvailable: false });
    expect(result.modules[0].testsPassed).toBe(false);
    expect(result.modules[0].integrationConfiguredPercent).toBe(0);
    expect(result.modules[0].homologated).toBe(false);
    expect(result.modules[0].operationalPercent).toBe(0);
    expect(result.modules[0].blockers.length).toBeGreaterThan(0);
  });

  it('only credits matching passing Jest evidence and includes validation evidence', () => {
    const checkedAt = new Date().toISOString();
    const result = calculateProjectProgress({
      specs: [spec],
      evidence: {
        tests: { passed: true, files: ['tests/projectProgressService.test.ts'], fileTimestamps: { 'tests/projectProgressService.test.ts': checkedAt }, completedAt: checkedAt },
        typecheck: { passed: true, at: checkedAt },
        build: { passed: true, at: checkedAt },
      },
      adminConfigured: true, dbAvailable: true, serverAvailable: true,
    });
    expect(result.modules[0].testsPassed).toBe(true);
    expect(result.modules[0].qualityPassed).toBe(true);
    expect(result.modules[0].homologated).toBe(false);
    expect(result.modules[0].technicalPercent).toBeGreaterThan(0);
    expect(result.remainingPercent).toBeGreaterThan(0);
  });

  it('reports missing operational tables as a persistence blocker', () => {
    const result = calculateProjectProgress({
      specs: [{ ...spec, models: ['Lead', 'SalesAction'] }],
      evidence: {}, adminConfigured: true, dbAvailable: true, tableNames: ['Lead'], serverAvailable: true,
    });
    expect(result.modules[0].persistenceObserved).toBe(false);
    expect(result.modules[0].blockers.join(' ')).toContain('SalesAction');
  });
});
