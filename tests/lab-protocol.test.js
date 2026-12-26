// Laboratory reading study (odd/tasks/modo-laboratorio.md, S2): four conditions with the same
// 30 min of reading in 60 min, and the block timer that says when to read and when to rest.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { LAB_CONDITIONS, LAB_SESSION_S, STUDY_CONDITION_IDS, labPhase, labSchedule, labTimerText } from '../src/lab/lab-protocol.js';

describe('laboratory conditions', () => {
  it('A, B, C and D read 30 min in a 60 min session, with blocks of 30 min, 10 min, 2 min and 30 s', () => {
    assert.deepEqual(STUDY_CONDITION_IDS, ['A', 'B', 'C', 'D']);
    assert.equal(LAB_SESSION_S, 3600);
    const blocks = { A: [1800, 1], B: [600, 3], C: [120, 15], D: [30, 60] };
    for (const [id, [blockS, count]] of Object.entries(blocks)) {
      const c = LAB_CONDITIONS[id];
      assert.equal(c.readS, blockS, id);
      assert.equal(c.restS, blockS, id);
      assert.equal(c.blocks, count, id);
      assert.equal(c.readS * c.blocks, 1800, `${id}: 30 min of reading`);
      assert.equal((c.readS + c.restS) * c.blocks, LAB_SESSION_S, `${id}: 60 min`);
    }
  });

  it('the schedule alternates read and rest, ending at 60 min', () => {
    const s = labSchedule('B');
    assert.deepEqual(s.map((x) => [x.phase, x.fromS, x.toS]), [
      ['read', 0, 600], ['rest', 600, 1200], ['read', 1200, 1800], ['rest', 1800, 2400], ['read', 2400, 3000], ['rest', 3000, 3600],
    ]);
    assert.throws(() => labSchedule('Z'), /condition/);
  });
});

describe('block timer', () => {
  it('says read or rest, the block and the time left', () => {
    assert.deepEqual(labPhase('B', 0), { phase: 'read', block: 1, blocks: 3, remainingS: 600, totalRemainingS: 3600 });
    assert.deepEqual(labPhase('B', 599.5), { phase: 'read', block: 1, blocks: 3, remainingS: 0.5, totalRemainingS: 3000.5 });
    assert.deepEqual(labPhase('B', 600), { phase: 'rest', block: 1, blocks: 3, remainingS: 600, totalRemainingS: 3000 });
    assert.deepEqual(labPhase('B', 1200), { phase: 'read', block: 2, blocks: 3, remainingS: 600, totalRemainingS: 2400 });
    assert.equal(labPhase('D', 45).phase, 'rest');
    assert.equal(labPhase('D', 45).block, 1);
    assert.equal(labPhase('C', 3599).block, 15);
  });

  it('done at the end of the session, and nothing before it starts', () => {
    assert.deepEqual(labPhase('A', 3600), { phase: 'done', block: 1, blocks: 1, remainingS: 0, totalRemainingS: 0 });
    assert.equal(labPhase('A', -1).phase, 'waiting');
  });
});

describe('what the timer shows', async () => {
  const { labTimerText } = await import('../src/lab/lab-protocol.js');
  it('the instruction, the block and the time left as minutes and seconds', () => {
    assert.deepEqual(labTimerText('B', 0), { phase: 'read', instruction: 'Leé', detail: 'Bloque 1 de 3 · quedan 10:00 · sesión: 60:00' });
    assert.deepEqual(labTimerText('B', 605), { phase: 'rest', instruction: 'Descansá', detail: 'Bloque 1 de 3 · quedan 9:55 · sesión: 49:55' });
    assert.equal(labTimerText('A', 3600).instruction, 'Sesión de laboratorio terminada: tocá «Finalizar sesión»');
    assert.equal(labTimerText('A', -1).instruction, 'Tocá «Iniciar» para empezar la sesión de laboratorio');
  });
});

describe('condition E: a test of the whole laboratory mode', () => {
  it('reads 30 s once, is marked as a test and is not a study condition', () => {
    const e = LAB_CONDITIONS.E;
    assert.equal(e.test, true);
    assert.equal(e.readS, 30);
    assert.equal(e.restS, 0);
    assert.equal(e.blocks, 1);
    assert.equal(e.sessionS, 30);
    assert.deepEqual(Object.keys(LAB_CONDITIONS), ['A', 'B', 'C', 'D', 'E']);
    assert.ok(!STUDY_CONDITION_IDS.includes('E'));
    assert.deepEqual(labSchedule('E'), [{ phase: 'read', block: 1, fromS: 0, toS: 30 }]);
  });

  it('the timer reads for 30 s and then the session is done', () => {
    assert.deepEqual(labPhase('E', 10), { phase: 'read', block: 1, blocks: 1, remainingS: 20, totalRemainingS: 20 });
    assert.equal(labPhase('E', 30).phase, 'done');
    assert.equal(labPhase('D', 30).phase, 'rest', 'the study conditions keep their 60 min');
    assert.match(labTimerText('E', -1).detail, /Prueba: 30 s de lectura/);
    assert.match(labTimerText('E', 30).detail, /\+5, \+15 y \+30 s/);
  });
});
