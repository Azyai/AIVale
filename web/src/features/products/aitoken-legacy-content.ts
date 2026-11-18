/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

export const FAQ_KEYS = [
  {
    questionKey: 'How do I get started?',
    answerKey:
      'Register an account, add funds to your wallet, create an API key, then connect your client to the API address shown on the key page.',
  },
  {
    questionKey: 'How does usage-based billing work?',
    answerKey:
      'Every model request is charged at its configured unit price according to actual usage. View model prices before use and inspect charges in Usage Logs.',
  },
  {
    questionKey: 'How are organization funds allocated?',
    answerKey:
      'Organization administrators create subordinate organizations or individual accounts. Allocations deduct the same amount from the administrator wallet and credit the recipient wallet.',
  },
  {
    questionKey: 'Which tools can I connect?',
    answerKey:
      'Any client that speaks the OpenAI-compatible API: Cherry Studio, Cline, Claude Code, Cursor, Codex, and hundreds more.',
  },
] as const
