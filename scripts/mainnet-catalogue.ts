/**
 * The tokens a mainnet pack deals. Native SOL can't sit in a private rollup
 * balance, so the SOL slot stays off; the first mainnet House stocks four
 * tokens (the Chase is always BTC or ETH). A slot set to null is off.
 */
export const MAINNET_MINTS: Record<string, string | null> = {
  SOL: null,
  BTC: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",
  ETH: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  WIF: null,
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  JTO: null,
  PYTH: null,
  RAY: null,
  POPCAT: null,
};
