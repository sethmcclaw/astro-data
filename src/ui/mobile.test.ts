import { describe, expect, it } from 'vitest';
import { escapeHtml, getResponsiveWheelSize } from './mobile';

describe('mobile helpers', () => {
  it('sizes the chart wheel for narrow screens', () => {
    expect(getResponsiveWheelSize(375)).toBe(343);
    expect(getResponsiveWheelSize(768)).toBe(420);
    expect(getResponsiveWheelSize(1440)).toBe(560);
  });

  it('escapes html for injected labels', () => {
    expect(escapeHtml(`Tom & Jerry <3 'quote' "double"`)).toBe(
      'Tom &amp; Jerry &lt;3 &#39;quote&#39; &quot;double&quot;',
    );
  });
});
