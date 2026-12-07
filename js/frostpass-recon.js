import { elevationAt, forts, frostpassExpansion } from './frostpass-map.js';

const FLIGHT_TIME = 12 * frostpassExpansion;
const REVEAL_RADIUS = 150;
const REVEAL_TIME = 4;

export function startRecon(sim, side, armory) {
  const home = forts[side].rally;
  const enemy = forts[side === 'p' ? 'e' : 'p'].rally;
  const path = [home, { x: armory.x, y: armory.y }, enemy];
  const lengths = path.slice(1).map((point, i) => Math.hypot(point.x - path[i].x, point.y - path[i].y));
  sim.reconFlights.push({
    side, path, lengths, startAt: sim.t, endAt: sim.t + FLIGHT_TIME,
    x: home.x, y: home.y, heading: 0, altitude: elevationAt(home.x, home.y) + 110 * frostpassExpansion,
  });
}

export function updateRecon(sim) {
  sim.reconFlights = sim.reconFlights.filter(flight => sim.t < flight.endAt);
  for (const flight of sim.reconFlights) {
    const phase = (sim.t - flight.startAt) / FLIGHT_TIME;
    const [first, second] = flight.lengths;
    const traveled = (first + second) * phase;
    const leg = Number(traveled >= first);
    const fraction = leg ? (traveled - first) / second : traveled / first;
    const a = flight.path[leg], b = flight.path[leg + 1];
    flight.x = a.x + (b.x - a.x) * fraction;
    flight.y = a.y + (b.y - a.y) * fraction;
    flight.heading = Math.atan2(b.y - a.y, b.x - a.x);
    flight.altitude = Math.max(elevationAt(flight.x, flight.y) + 85 * frostpassExpansion,
      (118 + 70 * Math.sin(phase * Math.PI)) * frostpassExpansion);

    for (const enemy of sim.units) {
      if (enemy.dead || enemy.side === flight.side || !enemy.stealth
          || Math.hypot(enemy.x - flight.x, enemy.y - flight.y) > REVEAL_RADIUS) continue;
      enemy.spotted = true;
      for (const observer of sim.units) {
        if (observer.dead || observer.side !== flight.side) continue;
        enemy.seenBy[observer.id] = Math.max(enemy.seenBy[observer.id] || 0, sim.t + REVEAL_TIME);
      }
    }
  }
}
