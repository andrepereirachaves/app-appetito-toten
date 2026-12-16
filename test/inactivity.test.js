const test = require('node:test');
const assert = require('node:assert/strict');
const { InactivityController } = require('../src/main/inactivity');

function createFakeTimers() {
  let nextId = 1;
  const tasks = new Map();

  return {
    setTimer(fn, ms) {
      const id = nextId++;
      tasks.set(id, { fn, ms });
      return id;
    },
    clearTimer(id) {
      tasks.delete(id);
    },
    runNext() {
      const first = tasks.entries().next();
      if (first.done) return false;
      const [id, task] = first.value;
      tasks.delete(id);
      task.fn();
      return true;
    },
    pendingCount() {
      return tasks.size;
    },
  };
}

test('InactivityController dispara retorno ao inicio apos inatividade e reinicia contagem com atividade', () => {
  const timers = createFakeTimers();
  let timeouts = 0;

  const ctrl = new InactivityController({
    timeoutMs: 5000,
    onTimeout: () => {
      timeouts += 1;
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  assert.equal(timers.pendingCount(), 0);

  ctrl.recordActivity();
  assert.equal(timers.pendingCount(), 1);

  ctrl.recordActivity();
  assert.equal(timers.pendingCount(), 1);

  assert.equal(timers.runNext(), true);
  assert.equal(timeouts, 1);
  assert.equal(timers.pendingCount(), 0);
});

test('InactivityController respeita pause, resume e reset', () => {
  const timers = createFakeTimers();
  let timeouts = 0;

  const ctrl = new InactivityController({
    timeoutMs: 3000,
    onTimeout: () => {
      timeouts += 1;
    },
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
  });

  ctrl.recordActivity();
  assert.equal(timers.pendingCount(), 1);

  ctrl.pause();
  assert.equal(timers.pendingCount(), 0);

  ctrl.recordActivity();
  assert.equal(timers.pendingCount(), 0);

  ctrl.resume();
  assert.equal(timers.pendingCount(), 1);

  ctrl.reset();
  assert.equal(timers.pendingCount(), 0);
  assert.equal(timeouts, 0);
});
