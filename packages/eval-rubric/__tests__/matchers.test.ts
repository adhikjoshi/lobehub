import type { EvalBenchmarkRubric } from '@lobechat/types';
import { describe, expect, it } from 'vitest';

import { match } from '../src';

const rubric = (type: string, config: any = {}): EvalBenchmarkRubric => ({
  config,
  id: 'test',
  name: 'test',
  type: type as any,
  weight: 1,
});

describe('match - equals', () => {
  it('should pass on exact match (case-insensitive)', async () => {
    expect(
      (await match({ actual: 'Hello', expected: 'hello', rubric: rubric('equals') })).passed,
    ).toBe(true);
  });

  it('should fail on mismatch', async () => {
    expect(
      (await match({ actual: 'Hello', expected: 'world', rubric: rubric('equals') })).passed,
    ).toBe(false);
  });

  it('should trim whitespace', async () => {
    expect(
      (await match({ actual: '  answer  ', expected: 'answer', rubric: rubric('equals') })).passed,
    ).toBe(true);
  });
});

describe('match - contains', () => {
  it('should pass when actual contains expected', async () => {
    expect(
      (await match({ actual: 'The answer is 42', expected: '42', rubric: rubric('contains') }))
        .passed,
    ).toBe(true);
  });

  it('should fail when not contained', async () => {
    expect(
      (await match({ actual: 'no match', expected: '42', rubric: rubric('contains') })).passed,
    ).toBe(false);
  });
});

describe('match - starts-with', () => {
  it('should pass when starts with expected', async () => {
    expect(
      (await match({ actual: 'Hello world', expected: 'hello', rubric: rubric('starts-with') }))
        .passed,
    ).toBe(true);
  });
});

describe('match - ends-with', () => {
  it('should pass when ends with expected', async () => {
    expect(
      (await match({ actual: 'Hello world', expected: 'world', rubric: rubric('ends-with') }))
        .passed,
    ).toBe(true);
  });
});

describe('match - regex', () => {
  it('should pass when pattern matches', async () => {
    expect(
      (
        await match({
          actual: 'answer: 42',
          expected: undefined,
          rubric: rubric('regex', { pattern: '\\d+' }),
        })
      ).passed,
    ).toBe(true);
  });

  it('should fail when no match', async () => {
    expect(
      (
        await match({
          actual: 'no numbers',
          expected: undefined,
          rubric: rubric('regex', { pattern: '\\d+' }),
        })
      ).passed,
    ).toBe(false);
  });
});

describe('match - any-of', () => {
  it('should pass when matching any candidate', async () => {
    const r = rubric('any-of', { values: ['cat', 'dog', 'bird'] });
    expect((await match({ actual: 'Dog', expected: undefined, rubric: r })).passed).toBe(true);
  });

  it('should fail when none match', async () => {
    const r = rubric('any-of', { values: ['cat', 'dog'] });
    expect((await match({ actual: 'fish', expected: undefined, rubric: r })).passed).toBe(false);
  });

  it('should respect caseSensitive flag', async () => {
    const r = rubric('any-of', { values: ['Dog'], caseSensitive: true });
    expect((await match({ actual: 'dog', expected: undefined, rubric: r })).passed).toBe(false);
    expect((await match({ actual: 'Dog', expected: undefined, rubric: r })).passed).toBe(true);
  });
});

describe('match - numeric', () => {
  it('should pass within tolerance', async () => {
    const r = rubric('numeric', { value: 42, tolerance: 0.5 });
    expect((await match({ actual: '42.3', expected: '42', rubric: r })).passed).toBe(true);
  });

  it('should fail outside tolerance', async () => {
    const r = rubric('numeric', { value: 42, tolerance: 0.01 });
    expect((await match({ actual: '43', expected: '42', rubric: r })).passed).toBe(false);
  });

  it('should extract number from text', async () => {
    const r = rubric('numeric', { value: 9, tolerance: 0.01 });
    expect((await match({ actual: 'The answer is $9.00', expected: '9', rubric: r })).passed).toBe(
      true,
    );
  });
});

describe('match - json-schema', () => {
  const schema = {
    type: 'object',
    properties: { name: { type: 'string' }, age: { type: 'number' } },
    required: ['name'],
  };

  it('should pass when JSON matches schema', async () => {
    const r = rubric('json-schema', { schema });
    const result = await match({
      actual: '{"name":"Alice","age":30}',
      expected: undefined,
      rubric: r,
    });
    expect(result.passed).toBe(true);
    expect(result.score).toBe(1);
  });

  it('should fail when JSON does not match schema', async () => {
    const r = rubric('json-schema', { schema });
    const result = await match({
      actual: '{"age":"not a number"}',
      expected: undefined,
      rubric: r,
    });
    expect(result.passed).toBe(false);
    expect(result.score).toBe(0);
    expect(result.reason).toBeDefined();
  });

  it('should fail when output is not valid JSON', async () => {
    const r = rubric('json-schema', { schema });
    const result = await match({ actual: 'not json at all', expected: undefined, rubric: r });
    expect(result.passed).toBe(false);
    expect(result.score).toBe(0);
    expect(result.reason).toBe('Output is not valid JSON');
  });
});

describe('match - levenshtein', () => {
  it('should pass for similar strings', async () => {
    const r = rubric('levenshtein', { threshold: 0.7 });
    expect((await match({ actual: 'hello', expected: 'helo', rubric: r })).passed).toBe(true);
  });

  it('should fail for dissimilar strings', async () => {
    const r = rubric('levenshtein', { threshold: 0.9 });
    expect((await match({ actual: 'hello', expected: 'world', rubric: r })).passed).toBe(false);
  });

  it('should return similarity score', async () => {
    const r = rubric('levenshtein', { threshold: 0 });
    const result = await match({ actual: 'abc', expected: 'abc', rubric: r });
    expect(result.score).toBe(1);
  });
});
