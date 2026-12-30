import { resolveAutomationPlatforms, scheduleFor, SOCIAL_DAILY_SLOTS } from '../src/modules/social-media-factory/social-media-factory.automation';

describe('social automation platform selection', () => {
  it('preserves legacy all-platform behavior when no selection was saved', () => {
    expect(resolveAutomationPlatforms({})).toEqual([
      'INSTAGRAM', 'FACEBOOK', 'TIKTOK', 'YOUTUBE', 'GOOGLE_BUSINESS', 'PINTEREST'
    ]);
  });

  it('uses only selected supported platforms and removes duplicates', () => {
    expect(resolveAutomationPlatforms({ autoPublishPlatforms: ['instagram', 'FACEBOOK', 'INSTAGRAM', 'UNKNOWN'] }))
      .toEqual(['INSTAGRAM', 'FACEBOOK']);
  });

  it('returns no channels for an explicitly empty selection', () => {
    expect(resolveAutomationPlatforms({ autoPublishPlatforms: [] })).toEqual([]);
  });
});

describe('social automation daily publishing slots', () => {
  it('defines five local-time slots for the five-post daily target', () => {
    expect(SOCIAL_DAILY_SLOTS).toEqual([
      { hour: 9, minute: 0 },
      { hour: 11, minute: 30 },
      { hour: 14, minute: 0 },
      { hour: 16, minute: 30 },
      { hour: 19, minute: 0 },
    ]);
  });

  it('spaces each selected platform within a slot without losing the half-hour offset', () => {
    expect(scheduleFor('2030-07-15', 1, 2, 'America/Sao_Paulo').toISOString())
      .toBe('2030-07-15T14:40:00.000Z');
    expect(scheduleFor('2030-07-15', 4, 5, 'America/Sao_Paulo').toISOString())
      .toBe('2030-07-15T22:25:00.000Z');
  });
});
