'use strict';
importScripts('rules.js', 'ai.js');

self.onmessage = ({ data: { id, cells, size, side, options } }) => {
  const result = HexAI.chooseMove(cells, size, side, options);
  self.postMessage({ id, result });
};
