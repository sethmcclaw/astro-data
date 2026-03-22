// src/engine/transits.ts
// Transit calculation: current planet positions + aspects to natal chart.
// Assumes initEphemeris() has been called before any transit calculations.

import type { PlanetPosition, Aspect, ChartData, AspectType, PlanetName } from './types';
import { DISPLAY_PLANETS, ASPECT_ANGLES, BASE_ORBS, LUMINARY_BONUS } from './types';
import { calcJulianDay, calcPlanets } from './ephemeris';

export interface TransitData {
  date: string;           // "YYYY-MM-DD" of the transit
  transitPlanets: Omit<PlanetPosition, 'house'>[];  // current planet positions (no house assignment)
  transitAspects: Aspect[]; // aspects between transit planets and natal planets
}

export interface TransitAspectWithDates extends Aspect {
  startDate: string; // "YYYY-MM-DD" when the aspect first came within orb
  endDate: string;   // "YYYY-MM-DD" when the aspect leaves orb
}

export interface TransitDataWithDates extends TransitData {
  transitAspectsWithDates: TransitAspectWithDates[];
}

// Calculate transit planet positions for a given date.
// Returns positions at noon UTC for the given date.
export function calcTransitPlanets(date: string): Omit<PlanetPosition, 'house'>[] {
  const jd = calcJulianDay(date, '12:00', 'UTC');
  return calcPlanets(jd);
}

// Find aspects between transit planets and natal planets.
// Only checks cross-chart pairs (transit planet vs natal planet).
export function calcTransitAspects(
  transitPlanets: Omit<PlanetPosition, 'house'>[],
  natalPlanets: PlanetPosition[],
): Aspect[] {
  return detectTransitNatalAspects(transitPlanets, natalPlanets);
}

// Detect aspects between transit and natal planet pairs only.
function detectTransitNatalAspects(
  transitPlanets: Omit<PlanetPosition, 'house'>[],
  natalPlanets: PlanetPosition[],
): Aspect[] {
  const LUMINARIES = new Set<PlanetName>(['Sun', 'Moon']);
  const aspects: Aspect[] = [];

  const transitDisplay = transitPlanets.filter(p => DISPLAY_PLANETS.includes(p.planet));
  const natalDisplay = natalPlanets.filter(p => DISPLAY_PLANETS.includes(p.planet));

  for (const tp of transitDisplay) {
    for (const np of natalDisplay) {
      let diff = Math.abs(tp.longitude - np.longitude);
      if (diff > 180) diff = 360 - diff;

      for (const [aspectType, idealAngle] of Object.entries(ASPECT_ANGLES) as [AspectType, number][]) {
        const orb = Math.abs(diff - idealAngle);
        const base = BASE_ORBS[aspectType];
        const bonus = (LUMINARIES.has(tp.planet as PlanetName) || LUMINARIES.has(np.planet as PlanetName)) ? LUMINARY_BONUS : 0;
        const maxOrb = base + bonus;

        if (orb <= maxOrb) {
          aspects.push({
            planet1: tp.planet as PlanetName,
            planet2: np.planet as PlanetName,
            type: aspectType,
            angle: idealAngle,
            orb: Math.round(orb * 10) / 10,
          });
        }
      }
    }
  }

  return aspects;
}

// Full transit calculation for a given date against a natal chart.
export function calculateTransits(date: string, natalChart: ChartData): TransitData {
  const transitPlanets = calcTransitPlanets(date);
  const transitAspects = calcTransitAspects(transitPlanets, natalChart.planets);

  return {
    date,
    transitPlanets,
    transitAspects,
  };
}

// ---------------------------------------------------------------------------
// Date-range scanning
// ---------------------------------------------------------------------------

// Planets that move fast enough to warrant daily steps. Slow planets use 2-day steps.
const FAST_PLANETS = new Set<PlanetName>(['Sun', 'Moon', 'Mercury', 'Venus', 'Mars']);
const LUMINARIES_SET = new Set<PlanetName>(['Sun', 'Moon']);

// Step size in days for a given transit planet.
function stepDays(planet: PlanetName): number {
  return FAST_PLANETS.has(planet) ? 1 : 2;
}

// Add N days to a YYYY-MM-DD date string. Returns a new YYYY-MM-DD string.
function addDays(date: string, days: number): string {
  const d = new Date(date + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// Check whether a transit planet at the given longitude is within orb of a
// natal planet longitude for the given aspect type.
function isWithinOrb(
  transitLongitude: number,
  natalLongitude: number,
  aspectType: AspectType,
  transitPlanetName: PlanetName,
  natalPlanetName: PlanetName,
): boolean {
  let diff = Math.abs(transitLongitude - natalLongitude);
  if (diff > 180) diff = 360 - diff;

  const idealAngle = ASPECT_ANGLES[aspectType];
  const orb = Math.abs(diff - idealAngle);
  const base = BASE_ORBS[aspectType];
  const bonus = (LUMINARIES_SET.has(transitPlanetName) || LUMINARIES_SET.has(natalPlanetName))
    ? LUMINARY_BONUS
    : 0;

  return orb <= base + bonus;
}

// Get the longitude of a specific planet on a given date (noon UTC).
function getTransitLongitude(planet: PlanetName, date: string): number | null {
  const jd = calcJulianDay(date, '12:00', 'UTC');
  const positions = calcPlanets(jd);
  const pos = positions.find(p => p.planet === planet);
  return pos ? pos.longitude : null;
}

/**
 * Given a known-active transit aspect on referenceDate, scan backward and
 * forward to find the full date window during which it stays within orb.
 *
 * Caps search at 90 days in each direction to prevent runaway loops.
 */
export function findTransitDateRange(
  transitPlanet: PlanetName,
  natalPlanet: PlanetName,
  aspectType: AspectType,
  referenceDate: string,
  natalChart: ChartData,
): { startDate: string; endDate: string } {
  const MAX_DAYS = 90;
  const step = stepDays(transitPlanet);

  // Natal planet longitude is fixed (birth chart).
  const natalPos = natalChart.planets.find(p => p.planet === natalPlanet);
  const natalLongitude = natalPos ? natalPos.longitude : 0;

  // Scan backward to find startDate.
  let startDate = referenceDate;
  for (let i = step; i <= MAX_DAYS; i += step) {
    const candidate = addDays(referenceDate, -i);
    const lon = getTransitLongitude(transitPlanet, candidate);
    if (lon === null) break;
    if (!isWithinOrb(lon, natalLongitude, aspectType, transitPlanet, natalPlanet)) break;
    startDate = candidate;
  }

  // Scan forward to find endDate.
  let endDate = referenceDate;
  for (let i = step; i <= MAX_DAYS; i += step) {
    const candidate = addDays(referenceDate, i);
    const lon = getTransitLongitude(transitPlanet, candidate);
    if (lon === null) break;
    if (!isWithinOrb(lon, natalLongitude, aspectType, transitPlanet, natalPlanet)) break;
    endDate = candidate;
  }

  return { startDate, endDate };
}

/**
 * Full transit calculation with date ranges attached to each aspect.
 * Calls calculateTransits() then enriches each aspect with startDate/endDate.
 */
export function calculateTransitsWithDates(date: string, natalChart: ChartData): TransitDataWithDates {
  const transitData = calculateTransits(date, natalChart);

  const transitAspectsWithDates: TransitAspectWithDates[] = transitData.transitAspects.map(aspect => {
    const { startDate, endDate } = findTransitDateRange(
      aspect.planet1,
      aspect.planet2,
      aspect.type,
      date,
      natalChart,
    );
    return { ...aspect, startDate, endDate };
  });

  return {
    ...transitData,
    transitAspectsWithDates,
  };
}
