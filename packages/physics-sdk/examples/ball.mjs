import { PhysicsWorld, versionInfo } from '@billow-css/basegravity';

const world = new PhysicsWorld();
const ball = world.addBall({ height: 1 });
const start = ball.position[1];
world.step(120);
const vertices = ball.writePositions();
if (!(ball.position[1] < start) || !vertices.every(Number.isFinite)) {
  throw new Error('Unexpected physics result');
}
console.log(versionInfo, ball.position, vertices.length / 3, 'vertices');
world.dispose();
