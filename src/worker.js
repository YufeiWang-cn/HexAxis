'use strict';
importScripts('rules.js', 'ai.js');

self.onmessage = ({ data: { cells, size, side, options } }) => {
  self.postMessage(HexAI.chooseMove(cells, size, side, options));
};
