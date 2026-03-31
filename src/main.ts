// src/main.ts
// Gachi Pachi -- Natal Chart Tool
// Entry point: init WASM, load saved people, mount screen router.

import { initEphemeris } from './engine/ephemeris';
import { calculateChart } from './engine/chart';
import { calculateTransits } from './engine/transits';
import { Router } from './router';
import { getState, setState } from './store/state';
import { loadPeople, bumpUsage, sortByFrequency } from './store/persistence';
import { renderWheelCanvas } from './render/wheel-canvas';
import { renderPlanetTable, renderAspectTable } from './render/tables';
import { renderTransitList, renderTransitPlanets } from './render/transit';
import { createGalaxy } from './ui/galaxy';
import { OnboardingFlow } from './ui/onboarding';
import type { Person, ChartData } from './engine/types';
import { DISPLAY_PLANETS } from './engine/types';
import { getPlanetInSignText, getPlanetInHouseText } from './data/interpretations';
import { longitudeToSign } from './engine/houses';
import { escapeHtml, getResponsiveWheelSize } from './ui/mobile';

// Accent color used across landing and chart
const ACCENT = '#6ea8fe';
const MOBILE_BREAKPOINT = 900;
// const ACCENT_DIM = 'rgba(110, 168, 254, 0.6)';

function isTouchLayout(): boolean {
  return window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 || window.innerWidth < MOBILE_BREAKPOINT;
}

function wireActionButtons(root: ParentNode, handlers: Record<string, () => void>) {
  for (const [action, handler] of Object.entries(handlers)) {
    root.querySelectorAll<HTMLElement>(`[data-action="${action}"]`).forEach((node) => {
      node.addEventListener('click', handler);
    });
  }
}

// ---------------------------------------------------------------------------
// Global styles
// ---------------------------------------------------------------------------
function injectStyles() {
  // Load pixel font for landing title
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Press+Start+2P&family=Silkscreen:wght@400;700&display=swap';
  document.head.appendChild(link);

  const style = document.createElement('style');
  style.textContent = `
    * { margin: 0; padding: 0; box-sizing: border-box; }
    html, body { height: 100%; background: #0a0a0a; color: #d0d0d0; overflow-x: hidden; }
    body { font-family: 'SF Mono', 'Fira Code', 'Cascadia Code', 'JetBrains Mono', monospace; }
    #app { min-height: 100vh; position: relative; }

    /* Landing */
    .landing { position: relative; width: 100%; min-height: 100dvh; display: flex; flex-direction: column;
      justify-content: center; align-items: center; overflow: hidden; cursor: pointer; }
    .landing-text { position: relative; z-index: 1; text-align: center; }
    .landing-title {
      font-family: 'Press Start 2P', 'Silkscreen', monospace;
      font-size: clamp(36px, 6vw, 72px); font-weight: 400; letter-spacing: 0.12em;
      color: #c0d4ff; text-transform: uppercase; line-height: 1;
      text-shadow: 0 0 60px rgba(80, 130, 255, 0.5), 0 0 120px rgba(60, 100, 220, 0.2);
      image-rendering: pixelated;
    }
    .landing-sub { display: none; }
    .landing-prompt {
      font-family: 'SF Mono', 'Fira Code', monospace;
      font-size: 16px; color: rgba(200, 200, 200, 0.5); margin-top: 60px;
      letter-spacing: 0.2em; animation: pulse 3s ease-in-out infinite;
      user-select: none;
    }
    .landing-cta {
      margin-top: 18px;
      border: 1px solid rgba(192, 212, 255, 0.25);
      border-radius: 999px;
      padding: 12px 18px;
      background: rgba(10, 10, 10, 0.35);
      color: #dce8ff;
      font: inherit;
      font-size: 13px;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }
    .landing-cta:hover { border-color: rgba(192, 212, 255, 0.6); }
    @keyframes pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 0.85; } }

    /* Chart screen */
    .chart-screen { display: flex; gap: 24px; padding: 20px; min-height: 100dvh; }
    .chart-wheel { flex-shrink: 0; }
    .chart-wheel canvas { display: block; max-width: 100%; height: auto; }
    .chart-wheel pre {
      font-size: 13px; line-height: 1.15; color: #888;
      white-space: pre; font-family: inherit;
    }
    .chart-panels { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 20px; }

    .big-three-header {
      text-transform: uppercase; line-height: 1.1;
    }
    .big-three-name {
      font-family: 'Press Start 2P', 'Silkscreen', monospace;
      font-size: clamp(16px, 2.5vw, 26px); font-weight: 400; letter-spacing: 0.08em;
      color: ${ACCENT};
      display: block; margin-top: 6px;
    }
    .big-three-prefix { color: #555; font-weight: 400; font-size: 11px; letter-spacing: 0.2em; display: block; }
    .big-three-row { display: flex; gap: 16px; margin-top: 12px; font-size: 13px; color: #aaa; }
    .big-three-item { display: flex; flex-direction: column; gap: 2px; }
    .big-three-label { font-size: 10px; color: #555; letter-spacing: 0.15em; text-transform: uppercase; }
    .big-three-value { color: #ccc; font-weight: 600; }

    .data-table { font-size: 12px; line-height: 1.6; }
    .data-table-title { font-size: 11px; letter-spacing: 0.2em; text-transform: uppercase; color: #555; margin-bottom: 8px; }
    .data-table pre { white-space: pre; font-family: inherit; color: #999; }

    .nav-bar {
      display: flex; flex-wrap: wrap; gap: 12px; padding: 16px 20px; border-top: 1px solid #1a1a1a;
      font-size: 13px; color: #555; background: #0a0a0a;
      position: sticky; bottom: 0;
    }
    .nav-bar kbd {
      display: inline-block; padding: 1px 6px; border: 1px solid #333; border-radius: 3px;
      color: #888; font-family: inherit; font-size: 12px; margin-right: 4px;
    }
    .nav-bar .ui-btn {
      min-height: 44px;
      padding: 10px 14px;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      flex: 0 1 auto;
    }
    .nav-bar .ui-btn:hover { color: ${ACCENT}; }

    .ui-btn {
      appearance: none;
      border: 1px solid #2a2a2a;
      border-radius: 12px;
      background: rgba(15, 15, 15, 0.92);
      color: #d0d0d0;
      font: inherit;
      cursor: pointer;
      touch-action: manipulation;
      -webkit-tap-highlight-color: transparent;
    }
    .ui-btn.primary {
      border-color: rgba(110, 168, 254, 0.3);
      background: rgba(110, 168, 254, 0.12);
      color: #e6eeff;
    }
    .ui-btn.ghost {
      background: rgba(15, 15, 15, 0.72);
      color: #aaa;
    }
    .ui-btn:hover { border-color: rgba(110, 168, 254, 0.55); }
    .ui-btn:focus-visible {
      outline: 2px solid rgba(110, 168, 254, 0.65);
      outline-offset: 2px;
    }

    /* Person select */
    .person-select { padding: 40px; max-width: 720px; }
    .person-select h2 { font-size: 14px; letter-spacing: 0.2em; text-transform: uppercase; color: #555; margin-bottom: 20px; }
    .person-list { display: flex; flex-direction: column; gap: 10px; }
    .person-item { width: 100%; text-align: left; padding: 12px 14px; border: 1px solid #202020; border-radius: 14px; cursor: pointer; color: #888; font-size: 14px; background: rgba(15, 15, 15, 0.6); }
    .person-item.active { border-color: rgba(110, 168, 254, 0.5); color: #e2e2e2; background: rgba(110, 168, 254, 0.08); }
    .person-item .views { color: #444; font-size: 12px; margin-left: 8px; }
    .person-new { width: 100%; text-align: left; padding: 12px 14px; color: #ddd; font-size: 14px; margin-top: 12px; cursor: pointer; border: 1px dashed #2b2b2b; border-radius: 14px; background: rgba(15, 15, 15, 0.35); }
    .person-new.active { border-color: rgba(110, 168, 254, 0.5); color: #fff; }
    .person-hint { margin-top: 24px; font-size: 12px; color: #333; }

    .onboarding-form { display: flex; flex-direction: column; gap: 16px; }
    .onboarding-summary { display: flex; flex-direction: column; gap: 6px; color: #888; font-size: 13px; line-height: 1.5; }
    .onboarding-label { display: inline-block; min-width: 88px; color: #555; text-transform: uppercase; letter-spacing: 0.14em; font-size: 10px; }
    .onboarding-prompt { font-size: 15px; color: #ddd; }
    .onboarding-help { font-size: 12px; color: #666; line-height: 1.5; }
    .onboarding-input {
      width: 100%;
      min-height: 48px;
      padding: 14px 16px;
      border-radius: 14px;
      border: 1px solid #2a2a2a;
      background: rgba(15, 15, 15, 0.95);
      color: #e5e5e5;
      font: inherit;
      font-size: 16px;
    }
    .onboarding-input:focus {
      outline: none;
      border-color: rgba(110, 168, 254, 0.65);
      box-shadow: 0 0 0 2px rgba(110, 168, 254, 0.15);
    }
    .onboarding-actions { display: flex; flex-wrap: wrap; gap: 12px; }
    .onboarding-actions .ui-btn { min-height: 44px; padding: 10px 16px; }

    /* Interpretations */
    .interp-screen { padding: 20px; max-width: 700px; }
    .interp-screen h2 { font-size: 14px; letter-spacing: 0.2em; text-transform: uppercase; color: ${ACCENT}; margin-bottom: 20px; }
    .interp-section { margin-bottom: 24px; }
    .interp-section h3 { font-size: 11px; letter-spacing: 0.15em; text-transform: uppercase; color: #555; margin-bottom: 12px; }
    .interp-entry { margin-bottom: 12px; }
    .interp-entry .placement { color: #aaa; font-weight: 600; font-size: 13px; }
    .interp-entry .text { color: #666; font-size: 12px; margin-top: 2px; line-height: 1.5; }

    /* Transit screen */
    .transit-screen { padding: 20px; }
    .transit-screen pre { white-space: pre; font-family: inherit; font-size: 12px; color: #999; line-height: 1.5; }

    @media (max-width: 900px) {
      .chart-screen { flex-direction: column; gap: 16px; }
      .chart-wheel { width: 100%; display: flex; justify-content: center; }
      .chart-panels { width: 100%; }
      .big-three-row { flex-wrap: wrap; }
      .nav-bar .ui-btn { flex: 1 1 calc(50% - 12px); justify-content: center; }
    }

    @media (max-width: 640px) {
      .landing-title { font-size: clamp(28px, 11vw, 48px); }
      .landing-prompt { margin-top: 32px; font-size: 12px; }
      .landing-cta { margin-top: 14px; width: min(100%, 300px); }
      .chart-screen, .person-select, .interp-screen, .transit-screen { padding: 16px; }
      .chart-wheel canvas { width: min(100%, 420px); }
      .data-table pre, .transit-screen pre { white-space: pre-wrap; overflow-wrap: anywhere; }
      .person-item, .person-new, .ui-btn, .onboarding-input { min-height: 48px; }
      .person-select { max-width: 100%; }
      .onboarding-actions .ui-btn { flex: 1 1 100%; justify-content: center; }
      .onboarding-summary { font-size: 12px; }
    }
  `;
  document.head.appendChild(style);
}

// ---------------------------------------------------------------------------
// App initialization
// ---------------------------------------------------------------------------
async function main() {
  injectStyles();
  const app = document.getElementById('app')!;

  // Loading screen
  app.innerHTML = '<div style="padding:40px;color:#333;font-size:13px">Initializing ephemeris...</div>';
  await initEphemeris();

  const router = new Router();
  let galaxyRef: { destroy: () => void } | null = null;
  let onboardingFlow: OnboardingFlow | null = null;

  // Render loop
  function render() {
    const screen = router.screen;
    const state = getState();

    // Clean up galaxy animation when leaving landing
    if (screen !== 'LANDING' && galaxyRef) {
      galaxyRef.destroy();
      galaxyRef = null;
    }
    // Reset onboarding when leaving that screen
    if (screen !== 'ONBOARDING') {
      onboardingFlow = null;
    }

    switch (screen) {
      case 'LANDING': {
        const handleEnter = () => {
          const people = sortByFrequency(loadPeople());
          if (people.length > 0) {
            router.setScreen('PERSON_SELECT');
            render();
          } else {
            router.transition('ENTER');
          }
        };
        showLanding(app, handleEnter);
        galaxyRef = createGalaxy(app.querySelector('.landing')!);
        break;
      }
      case 'PERSON_SELECT':
        showPersonSelect(app, sortByFrequency(loadPeople()), router);
        break;
      case 'CHART':
        if (state.chartData) showChart(app, state.chartData, router);
        break;
      case 'TRANSIT':
        if (state.chartData && state.transitData) showTransit(app, state.chartData, state.transitData, router);
        break;
      case 'INTERPRETATIONS':
        if (state.chartData) showInterpretations(app, state.chartData, router);
        break;
      case 'ONBOARDING':
        if (!onboardingFlow) {
          onboardingFlow = new OnboardingFlow(
            (person) => {
              // Person created, calculate chart and navigate
              const chart = calculateChart(person);
              setState({ activePerson: person, chartData: chart, navCursor: 0 });
              onboardingFlow = null;
              router.transition('PERSON_SELECTED');
            },
            () => {
              // Cancelled
              onboardingFlow = null;
              router.transition('EXIT');
            },
          );
        }
        showOnboarding(app, onboardingFlow, render);
        break;
    }
  }

  router.onTransition(render);

  // Global keyboard handler
  document.addEventListener('keydown', (e) => {
    const screen = router.screen;
    const state = getState();

    switch (screen) {
      case 'LANDING':
        if (e.key === 'Enter') {
          const people = sortByFrequency(loadPeople());
          if (people.length > 0) {
            router.setScreen('PERSON_SELECT');
            render();
          } else {
            router.transition('ENTER');
          }
        }
        break;

      case 'PERSON_SELECT': {
        const people = sortByFrequency(loadPeople());
        if (e.key === 'ArrowUp') {
          setState({ navCursor: Math.max(0, state.navCursor - 1) });
          render();
        } else if (e.key === 'ArrowDown') {
          setState({ navCursor: Math.min(people.length, state.navCursor + 1) });
          render();
        } else if (e.key === 'Enter') {
          if (state.navCursor < people.length) {
            selectPerson(people[state.navCursor], router);
          } else {
            router.transition('NEW_PERSON');
          }
        } else if (e.key === 'q' || e.key === 'Q') {
          router.transition('EXIT');
        }
        break;
      }

      case 'CHART':
        if (e.key === 't' || e.key === 'T') {
          if (state.chartData) {
            const transits = calculateTransits(state.transitDate, state.chartData);
            setState({ transitData: transits });
          }
          router.transition('SEE_TRANSITS');
        } else if (e.key === 'i' || e.key === 'I') {
          router.transition('SEE_INTERPRETATIONS');
        } else if (e.key === 'n' || e.key === 'N') {
          setState({ navCursor: 0 });
          router.transition('NEW_PERSON');
        } else if (e.key === 'q' || e.key === 'Q') {
          router.transition('EXIT');
        }
        break;

      case 'TRANSIT':
      case 'INTERPRETATIONS':
        if (e.key === 'b' || e.key === 'B') router.transition('BACK_TO_CHART');
        else if (e.key === 'q' || e.key === 'Q') router.transition('EXIT');
        break;

      case 'ONBOARDING':
        if (onboardingFlow) {
          const handled = onboardingFlow.handleKey(e);
          if (handled) render();
        }
        break;
    }
  });

  render();
}

// ---------------------------------------------------------------------------
// Landing screen
// ---------------------------------------------------------------------------
function showLanding(app: HTMLElement, onEnter: () => void) {
  app.innerHTML = `
    <div class="landing">
      <div class="landing-text">
        <div class="landing-title">ASTRODATA</div>
        <div class="landing-sub">natal charts and transits</div>
        <div class="landing-prompt">press enter or tap</div>
        <button class="landing-cta" type="button">Tap to start</button>
      </div>
    </div>
  `;

  const landing = app.querySelector('.landing');
  if (landing) {
    landing.addEventListener('click', onEnter);
  }
}

// ---------------------------------------------------------------------------
// Person select screen
// ---------------------------------------------------------------------------
function showPersonSelect(app: HTMLElement, people: Person[], router: Router) {
  const state = getState();
  let items = '';
  people.forEach((p, i) => {
    const active = i === state.navCursor ? ' active' : '';
    const views = p.usageCount > 0 ? `<span class="views">${p.usageCount} views</span>` : '';
    items += `<button type="button" class="person-item${active}" data-action="person-${i}">${i + 1}. ${escapeHtml(p.name)} &mdash; ${escapeHtml(p.birthCity)}${views}</button>`;
  });
  const newActive = people.length === state.navCursor ? ' active' : '';

  app.innerHTML = `
    <div class="person-select">
      <h2>Select a person</h2>
      <div class="person-list">
        ${items}
      </div>
      <button type="button" class="person-new${newActive}" data-action="new-person">+ New person</button>
      <div class="person-hint">Tap a person or use Arrow keys and Enter.</div>
      <div class="person-hint">Mobile tip: every row is a button now.</div>
    </div>
  `;

  people.forEach((person, i) => {
    app.querySelector(`[data-action="person-${i}"]`)?.addEventListener('click', () => selectPerson(person, router));
  });
  app.querySelector('[data-action="new-person"]')?.addEventListener('click', () => {
    setState({ navCursor: 0 });
    router.transition('NEW_PERSON');
  });
}

// ---------------------------------------------------------------------------
// Chart screen
// ---------------------------------------------------------------------------
function showChart(app: HTMLElement, chartData: ChartData, router: Router) {
  const planetTable = renderPlanetTable(chartData);
  const aspectTable = renderAspectTable(chartData);

  const sun = chartData.planets.find(p => p.planet === 'Sun');
  const moon = chartData.planets.find(p => p.planet === 'Moon');
  const { sign: ascSign } = longitudeToSign(chartData.ascendant);
  const wheelSize = getResponsiveWheelSize(window.innerWidth - 32);

  app.innerHTML = `
    <div class="chart-screen">
      <div class="chart-wheel" id="wheel-container"></div>
      <div class="chart-panels">
        <div>
          <div class="big-three-header">
            <span class="big-three-prefix">this is</span>
            <span class="big-three-name">${escapeHtml(chartData.person.name)}</span>
          </div>
          <div class="big-three-row">
            <div class="big-three-item">
              <span class="big-three-label">Sun</span>
              <span class="big-three-value">${sun?.sign ?? ''}</span>
            </div>
            <div class="big-three-item">
              <span class="big-three-label">Moon</span>
              <span class="big-three-value">${moon?.sign ?? ''}</span>
            </div>
            <div class="big-three-item">
              <span class="big-three-label">Ascendant</span>
              <span class="big-three-value">${ascSign}</span>
            </div>
          </div>
        </div>
        <div class="data-table">
          <div class="data-table-title">Planets</div>
          <pre>${planetTable}</pre>
        </div>
        <div class="data-table">
          <div class="data-table-title">Aspects</div>
          <pre>${aspectTable}</pre>
        </div>
      </div>
    </div>
    <div class="nav-bar" aria-label="Chart actions">
      <button type="button" class="ui-btn" data-action="chart-transits"><kbd>T</kbd> Transits</button>
      <button type="button" class="ui-btn" data-action="chart-interpretations"><kbd>I</kbd> Interpretations</button>
      <button type="button" class="ui-btn" data-action="chart-new-person"><kbd>N</kbd> New person</button>
      <button type="button" class="ui-btn" data-action="chart-exit"><kbd>Q</kbd> Exit</button>
    </div>
  `;

  const container = document.getElementById('wheel-container')!;
  const wheelCanvas = renderWheelCanvas(chartData, wheelSize);
  container.appendChild(wheelCanvas);

  wireActionButtons(app, {
    'chart-transits': () => {
      const currentState = getState();
      const transits = calculateTransits(currentState.transitDate, chartData);
      setState({ transitData: transits });
      router.transition('SEE_TRANSITS');
    },
    'chart-interpretations': () => router.transition('SEE_INTERPRETATIONS'),
    'chart-new-person': () => {
      setState({ navCursor: 0 });
      router.transition('NEW_PERSON');
    },
    'chart-exit': () => router.transition('EXIT'),
  });
}

// ---------------------------------------------------------------------------
// Transit screen
// ---------------------------------------------------------------------------
function showTransit(app: HTMLElement, chartData: ChartData, transitData: import('./engine/transits').TransitData, router: Router) {
  const positions = renderTransitPlanets(transitData);
  const list = renderTransitList(transitData);

  app.innerHTML = `
    <div class="transit-screen">
      <div class="big-three-header" style="margin-bottom:20px">
        <span class="big-three-prefix">transits for</span>
        <span class="big-three-name">${escapeHtml(chartData.person.name)}</span>
      </div>
      <div style="color:#555;font-size:13px;margin-bottom:20px">Date: ${transitData.date}</div>
      <pre>${positions}</pre>
      <pre style="margin-top:20px">${list}</pre>
    </div>
    <div class="nav-bar" aria-label="Transit actions">
      <button type="button" class="ui-btn" data-action="transit-back"><kbd>B</kbd> Back to chart</button>
      <button type="button" class="ui-btn" data-action="transit-exit"><kbd>Q</kbd> Exit</button>
    </div>
  `;

  wireActionButtons(app, {
    'transit-back': () => router.transition('BACK_TO_CHART'),
    'transit-exit': () => router.transition('EXIT'),
  });
}

// ---------------------------------------------------------------------------
// Interpretations screen
// ---------------------------------------------------------------------------
function showInterpretations(app: HTMLElement, chartData: ChartData, router: Router) {
  const displayPlanets = chartData.planets.filter(p => DISPLAY_PLANETS.includes(p.planet));

  let signEntries = '';
  for (const p of displayPlanets) {
    const text = getPlanetInSignText(p.planet, p.sign);
    if (text) {
      signEntries += `<div class="interp-entry"><div class="placement">${escapeHtml(p.planet)} in ${escapeHtml(p.sign)}</div><div class="text">${escapeHtml(text)}</div></div>`;
    }
  }

  let houseEntries = '';
  for (const p of displayPlanets) {
    const text = getPlanetInHouseText(p.planet, p.house);
    if (text) {
      houseEntries += `<div class="interp-entry"><div class="placement">${escapeHtml(p.planet)} in House ${p.house}</div><div class="text">${escapeHtml(text)}</div></div>`;
    }
  }

  app.innerHTML = `
    <div class="interp-screen">
      <h2>Interpretations for <span style="color:${ACCENT}">${escapeHtml(chartData.person.name)}</span></h2>
      <div class="interp-section">
        <h3>Planet in Sign</h3>
        ${signEntries}
      </div>
      <div class="interp-section">
        <h3>Planet in House</h3>
        ${houseEntries}
      </div>
    </div>
    <div class="nav-bar" aria-label="Interpretation actions">
      <button type="button" class="ui-btn" data-action="interp-back"><kbd>B</kbd> Back to chart</button>
      <button type="button" class="ui-btn" data-action="interp-exit"><kbd>Q</kbd> Exit</button>
    </div>
  `;

  wireActionButtons(app, {
    'interp-back': () => router.transition('BACK_TO_CHART'),
    'interp-exit': () => router.transition('EXIT'),
  });
}

// ---------------------------------------------------------------------------
// Onboarding screen
// ---------------------------------------------------------------------------
function showOnboarding(app: HTMLElement, flow: OnboardingFlow, rerender: () => void) {
  const touchLayout = isTouchLayout();

  if (!touchLayout) {
    const content = flow.render();
    app.innerHTML = `
      <div class="person-select" style="max-width:600px">
        <h2>New person</h2>
        <pre style="font-family:inherit;font-size:14px;color:#aaa;line-height:2">${escapeHtml(content)}</pre>
        <div class="person-hint" style="margin-top:32px">Esc to cancel</div>
      </div>
    `;
    return;
  }

  app.innerHTML = `
    <div class="person-select" style="max-width:600px">
      <h2>New person</h2>
      ${flow.render('html')}
    </div>
  `;

  const form = app.querySelector('.onboarding-form') as HTMLFormElement | null;
  const input = app.querySelector('.onboarding-input') as HTMLInputElement | null;
  const retryButton = app.querySelector('[data-action="retry"]');
  const cancelButton = app.querySelector('[data-action="cancel"]');
  const skipButton = app.querySelector('[data-action="skip-time"]');

  if (input) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
    input.addEventListener('input', () => flow.setInput(input.value));
  }

  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (retryButton) {
      flow.retryFromError();
    } else {
      flow.submit();
    }
    rerender();
  });

  cancelButton?.addEventListener('click', () => flow.cancel());
  skipButton?.addEventListener('click', () => {
    flow.setInput('');
    flow.submit();
    rerender();
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function selectPerson(person: Person, router: Router) {
  bumpUsage(person.id);
  const chart = calculateChart(person);
  setState({ activePerson: person, chartData: chart, navCursor: 0 });
  router.transition('PERSON_SELECTED');
}

main().catch(console.error);
