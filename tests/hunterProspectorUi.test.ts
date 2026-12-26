import { readFileSync } from 'fs';
import { join } from 'path';
import { Script } from 'vm';

describe('Hunter Prospector dashboard wiring', () => {
  const html = readFileSync(join(process.cwd(), 'public/site-factory.html'), 'utf8');
  const script = readFileSync(join(process.cwd(), 'public/rb-factory-dashboard.js'), 'utf8');

  it('parses the dashboard JavaScript without syntax errors', () => {
    expect(() => new Script(script)).not.toThrow();
  });

  it('exposes both prospecting modes in the RB Factory interface', () => {
    expect(html).toContain('id="btnHunterProspector"');
    expect(html).toContain('id="hunterProspectorModal"');
    expect(html).toContain('value="WEBSITE_CLIENTS"');
    expect(html).toContain('value="SEGMENT_REGION"');
    expect(html).toContain('id="hpLoadLeads"');
    expect(html).toContain('id="hpSavedLeads"');
  });

  it('submits the selected mode to the protected Hunter endpoint', () => {
    expect(script).toContain("API + '/hunter/prospect'");
    expect(script).toContain("API + '/hunter/businesses?'");
    expect(script).toContain("bind('btnHunterProspector', startHunterProspector)");
    expect(script).toContain("mode === 'SEGMENT_REGION'");
    expect(script).toContain("window.runHunterProspector = runHunterProspector");
  });
});
