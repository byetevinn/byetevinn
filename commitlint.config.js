export default {
  extends: ['@commitlint/config-conventional'],
  rules: {
    'type-enum': [
      2,
      'always',
      [
        'feat',
        'fix',
        'refactor',
        'test',
        'docs',
        'style',
        'perf',
        'ci',
        'build',
        'chore',
        'revert',
      ],
    ],
    'subject-case': [0],
  },
};
