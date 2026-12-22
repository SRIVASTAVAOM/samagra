import fs from 'fs';
import path from 'path';
import ts from 'typescript';

const mod: { exports: any } = { exports: {} };
new Function('module', 'exports', ts.transpileModule(fs.readFileSync(path.join(__dirname, '../../web-admin/src/lib/rollNumbers.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText)(mod, mod.exports);
const { giveAll, giveMissing, moveRow, repeated, byRoll } = mod.exports;
const kid = (adm: string, name: string, roll: string | null = null) => ({ id: adm, adm, name, roll });
const show = (rows: any[]) => rows.map((r) => `${r.roll}:${r.adm}`);

test('by admission number (22009 before 22010, 999 before 22001) and by name A to Z', () => {
  const list = [kid('22010', 'Vishal'), kid('22009', 'monu'), kid('999', 'Akshay'), kid('22001', 'Monu')];
  expect(show(giveAll(list, 'ADM'))).toEqual(['1:999', '2:22001', '3:22009', '4:22010']);
  expect(show(giveAll(list, 'NAME'))).toEqual(['1:999', '2:22001', '3:22009', '4:22010']);
});

test('only empty ones get a number; present numbers never change', () => {
  const list = [kid('1', 'A', '2'), kid('2', 'B'), kid('3', 'C', '05'), kid('4', 'D'), kid('5', 'E')];
  expect(show(giveMissing(list, 'ADM', true))).toEqual(['1:2', '2:1', '3:4', '4:5', '05:3']);
  expect(show(giveMissing(list, 'ADM', false))).toEqual(['2:1', '05:3', '6:2', '7:4', '8:5']);
});

test('up and down exchange the two numbers; a repeated number is found', () => {
  const list = giveAll([kid('1', 'A'), kid('2', 'B'), kid('3', 'C')], 'ADM');
  const m = moveRow(list, 2, -1);
  expect(show(m)).toEqual(['1:1', '2:3', '3:2']);
  expect(show(byRoll(m))).toEqual(show(m));
  expect(moveRow(list, 0, -1)).toEqual(list);
  expect(repeated(m).size).toBe(0);
  expect([...repeated([kid('1', 'A', '7'), kid('2', 'B', '07'), kid('3', 'C')])]).toEqual(['1', '2']);
});
