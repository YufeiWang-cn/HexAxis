'use strict';
importScripts('rules.js', 'search.js', 'resistance.js', 'virtual.js', 'ai.js');
const search = HexAI.createSearch();

self.onmessage = ({ data: { id, cells, size, side, options } }) => {
  const result = search(cells, size, side, options);
  self.postMessage({ id, result });
};
