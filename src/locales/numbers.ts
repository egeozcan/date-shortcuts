/** Names of the numbers above 31 that people write out in amounts, as in "ninety days". */
export function largerNumbers(names: Record<40 | 45 | 50 | 60 | 90 | 100, string>): string[][] {
  return Array.from({ length: 69 }, (_, i) => {
    const name = names[(i + 32) as keyof typeof names] as string | undefined;
    return name === undefined ? [] : [name];
  });
}
