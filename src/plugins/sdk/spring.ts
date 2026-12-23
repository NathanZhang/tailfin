export function spring(rate: number) {
  let value = 0,
    velocity = 0,
    previous = 0;
  return (goal: number, dt: number, snap: boolean, mean = 0) => {
    if (snap) {
      velocity = 0;
      previous = goal;
      value = goal + mean;
      return value;
    }
    if (dt <= 0) return value;
    const speed = (goal - previous) / dt;
    const lag = (2 * speed) / rate;
    const offset = value - previous - mean + lag;
    const relative = velocity - speed;
    const c = relative + rate * offset;
    const decay = Math.exp(-rate * dt);
    value = goal + mean - lag + (offset + c * dt) * decay;
    velocity = speed + (relative - rate * c * dt) * decay;
    previous = goal;
    return value;
  };
}
