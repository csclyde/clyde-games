import {test} from 'node:test';
import assert from 'node:assert/strict';
import {marketingBase,marketingProjects,marketingProjectName,supportsMarketing} from './marketing-projects.mjs';

test('all three games have scoped Marketing routes; unrelated projects do not', () => {
 assert.deepEqual(marketingProjects,['cursemark','necrovale','pathprodigy']);
 assert.equal(marketingBase('PathProdigy'),'/marketing/pathprodigy');
 assert.equal(marketingProjectName('pathprodigy'),'Path of the Prodigy');
 assert.equal(supportsMarketing('Game-Editor'),false);
 assert.throws(()=>marketingBase('../cursemark'));
});
