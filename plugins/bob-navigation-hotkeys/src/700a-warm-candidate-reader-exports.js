// Warm candidate reader exports. Sibling fragment so src/700-exports.js
// stays under the 1000-line cap.
Object.assign(module.exports.helpers, {
  WARM_CANDIDATE_PARALLEL_LIMIT,
  WARM_CANDIDATE_TWIN_VERSION,
  warmCandidateNormalizePath,
  warmCandidateYield,
  createWarmCandidateReader,
});
