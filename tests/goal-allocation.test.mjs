import test from 'node:test';
import assert from 'node:assert/strict';
import { availableGoalFunds } from '../src/finance/goal-allocation.ts';
import { emptyPortfolio } from '../src/finance/portfolio-model.ts';
test('goal defaults use latest account funds across dates, less existing reservations in exact cents',()=>{
 const p=emptyPortfolio();
 p.snapshots=[{id:'old',accountId:'kaf',cycleId:'old-cycle',phase:'closing',date:'2026-10-31',value:100,updatedAt:'2026-10-31T00:00:00Z'}, {id:'now',accountId:'kaf',cycleId:'',phase:'current',date:'2026-12-06',value:10341.57,updatedAt:'2026-12-06T00:00:00Z'}];
 assert.equal(availableGoalFunds(p,'kaf'),10341.57);
 p.allocations=[{id:'reserved',accountId:'kaf',goalId:'other',amount:100.01}];
 assert.equal(availableGoalFunds(p,'kaf'),10241.56);
 assert.equal(availableGoalFunds(p,'kaf','reserved'),10341.57);
 assert.equal(availableGoalFunds(p,'missing'),0);
 p.allocations[0].amount=20000;assert.equal(availableGoalFunds(p,'kaf'),0);
});
