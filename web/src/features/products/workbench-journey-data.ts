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
export type GraphNodeId =
  | 'request'
  | 'router'
  | 'research-supervisor'
  | 'coding-supervisor'
  | 'operations-supervisor'
  | 'evidence'
  | 'product'
  | 'analysis'
  | 'writer'
  | 'review'
  | 'answer'
export type JourneyBranch = {
  nodeId: GraphNodeId
  roleKey: string
  bodyKey: string
  finishAt: number
}
export type JourneyEvent = {
  titleKey: string
  bodyKey: string
  points?: string[]
  issue?: boolean
  parallel?: JourneyBranch[]
}
export type JourneySource = {
  title: string
  publisher: string
  url: string
  atStep: number
  noteKey: string
}
export type JourneyExample = {
  id: string
  titleKey: string
  questionKey: string
  events: JourneyEvent[]
  sources: JourneySource[]
  searches?: { atStep: number; queryKey: string }[]
  answer: {
    titleKey: string
    summaryKey: string
    sections: { titleKey: string; bodyKey: string }[]
    cautionKey: string
  }
}
export type JourneyStep = {
  titleKey: string
  roleKey: string
  durationMs: number
  activeNodes: GraphNodeId[]
}
export const ROUTER_GRAPH_NODES: Record<
  GraphNodeId,
  { titleKey: string; descriptionKey: string }
> = {
  request: {
    titleKey: 'Your question',
    descriptionKey: 'One request, one shared goal',
  },
  router: {
    titleKey: 'Intent Router',
    descriptionKey: 'Small model · intent classification',
  },
  'research-supervisor': {
    titleKey: 'Research Supervisor',
    descriptionKey: 'Research and feasibility planning',
  },
  'coding-supervisor': {
    titleKey: 'Development Supervisor',
    descriptionKey: 'Code and implementation tasks',
  },
  'operations-supervisor': {
    titleKey: 'Operations Supervisor',
    descriptionKey: 'Content and operations tasks',
  },
  evidence: {
    titleKey: 'Evidence Agent',
    descriptionKey: 'Read original research',
  },
  product: {
    titleKey: 'Product Agent',
    descriptionKey: 'Inspect product workflows',
  },
  analysis: {
    titleKey: 'Analysis Agent',
    descriptionKey: 'Compare entry points and risks',
  },
  writer: {
    titleKey: 'Writing Agent',
    descriptionKey: 'Join findings, then compose',
  },
  review: {
    titleKey: 'Review Agent',
    descriptionKey: 'Check claims and citations',
  },
  answer: {
    titleKey: 'Final answer',
    descriptionKey: 'Reviewed, with sources',
  },
}
export const AGENT_JOURNEY_STEPS: JourneyStep[] = [
  {
    titleKey: 'Recognize intent',
    roleKey: 'Intent Router',
    durationMs: 4000,
    activeNodes: ['router'],
  },
  {
    titleKey: 'Choose a supervisor',
    roleKey: 'Intent Router',
    durationMs: 3500,
    activeNodes: ['research-supervisor'],
  },
  {
    titleKey: 'Assemble the team',
    roleKey: 'Research Supervisor',
    durationMs: 4000,
    activeNodes: ['research-supervisor'],
  },
  {
    titleKey: 'Research in parallel',
    roleKey: 'Research team',
    durationMs: 10000,
    activeNodes: ['evidence', 'product', 'analysis'],
  },
  {
    titleKey: 'Join and write',
    roleKey: 'Writing Agent',
    durationMs: 4500,
    activeNodes: ['writer'],
  },
  {
    titleKey: 'Review the claims',
    roleKey: 'Review Agent',
    durationMs: 5500,
    activeNodes: ['review'],
  },
  {
    titleKey: 'Verify the evidence boundary',
    roleKey: 'Evidence Agent',
    durationMs: 5500,
    activeNodes: ['evidence'],
  },
  {
    titleKey: 'Finalize the response',
    roleKey: 'Research Supervisor',
    durationMs: 3000,
    activeNodes: ['research-supervisor', 'writer'],
  },
  {
    titleKey: 'Deliver the result',
    roleKey: 'Research Supervisor',
    durationMs: 8000,
    activeNodes: ['answer'],
  },
]
export const AGENT_JOURNEY_EXAMPLE: JourneyExample = {
  id: 'adaptive-research',
  searches: [
    {
      atStep: 3,
      queryKey:
        'AI assistance in customer support; resolution and human handover',
    },
    {
      atStep: 6,
      queryKey: 'Verify assisted work versus autonomous resolution',
    },
  ],
  titleKey: 'Research a market',
  questionKey:
    'Is an AI customer service product worth building? Research public evidence, compare entry points, and propose a four-week pilot.',
  events: [
    {
      titleKey: 'Identify the intent before choosing who works',
      bodyKey:
        'A lightweight intent Agent classifies this request as market research with feasibility planning. It passes the goal and constraints to the research route; no full specialist team is started yet.',
      points: ['Intent: market research with a pilot plan.'],
    },
    {
      titleKey: 'Select the Research Supervisor',
      bodyKey:
        'The router sends the request to the Research Supervisor. Development and Operations Supervisors are available routes, but this question does not activate them.',
    },
    {
      titleKey: 'Build the team from the task, not a fixed roster',
      bodyKey:
        'The Supervisor creates three bounded subtasks: verify research evidence, inspect a product workflow, and compare possible entry points. These tasks can run independently and share the same output contract.',
      points: [
        'Each specialist returns findings, sources, and unresolved questions.',
      ],
    },
    {
      titleKey: 'Dispatch three independent branches together',
      bodyKey:
        'The specialists work concurrently. Their results arrive at different times; writing waits until all three branches have returned.',
      parallel: [
        {
          nodeId: 'evidence',
          roleKey: 'Evidence Agent',
          bodyKey:
            'The original study concerns staff using AI assistance. It supports investigating assisted support work, not claiming that an autonomous Agent replaces a team.',
          finishAt: 0.64,
        },
        {
          nodeId: 'product',
          roleKey: 'Product Agent',
          bodyKey:
            'Product documentation separates resolution from human handover. A narrow pilot needs clear escalation paths for uncertain answers and sensitive actions.',
          finishAt: 0.82,
        },
        {
          nodeId: 'analysis',
          roleKey: 'Analysis Agent',
          bodyKey:
            'Compare documented product questions with broader service automation. Customer demand, budget, and willingness to pay remain hypotheses that require interviews.',
          finishAt: 1.0,
        },
      ],
    },
    {
      titleKey: 'Join all results before writing',
      bodyKey:
        'All three branches have returned. The Writing Agent combines the evidence, product observations, and analysis into a draft with a proposed starting point, a pilot plan, and assumptions to validate.',
    },
    {
      titleKey: 'Check the inference before it becomes a launch claim',
      bodyKey:
        'The reviewer flags a boundary that must be explicit: research on AI assisting staff cannot establish autonomous resolution. The Supervisor sends only this evidence question back for verification; the product and analysis branches keep their completed results.',
      issue: true,
    },
    {
      titleKey: 'Verify the evidence boundary',
      bodyKey:
        'The Evidence Agent rechecks the original study and workflow guidance. It confirms that the recommendation should stay focused on assisting staff and a bounded pilot. This is a targeted follow-up, not a rerun of the whole team.',
    },
    {
      titleKey: 'Update the draft and close the review loop',
      bodyKey:
        'The Supervisor merges the corrected evidence with the existing branch results. The writer revises the claim, and review checks the source scope and open customer questions before delivery.',
    },
    {
      titleKey: 'Deliver the reviewed recommendation',
      bodyKey:
        'The answer includes the recommended entry point, the four-week pilot, supporting sources, and the questions that still require customer evidence.',
    },
  ],
  sources: [
    {
      title: 'Generative AI at Work',
      publisher: 'NBER · 2023',
      url: 'https://www.nber.org/papers/w31161',
      atStep: 3,
      noteKey:
        'Research on AI assistance for customer support staff; not evidence of full automation.',
    },
    {
      title: 'Fin AI Agent outcomes',
      publisher: 'Intercom · Help',
      url: 'https://www.intercom.com/help/en/articles/8205718-fin-ai-agent-outcomes',
      atStep: 3,
      noteKey:
        'Product documentation distinguishing resolution from human handover.',
    },
    {
      title: 'Building effective agents',
      publisher: 'Anthropic · 2024',
      url: 'https://www.anthropic.com/research/building-effective-agents',
      atStep: 6,
      noteKey:
        'Start simple; use more complex workflows when the task warrants them.',
    },
  ],
  answer: {
    titleKey: 'AI customer service: a focused starting point',
    summaryKey: 'Start with a narrow pilot',
    sections: [
      {
        titleKey: 'Where to start',
        bodyKey:
          'Test documented product questions for a small B2B support team. Keep an explicit path to a person for uncertain answers and sensitive actions. This is a proposal to validate, not established market demand.',
      },
      {
        titleKey: 'A four-week pilot',
        bodyKey:
          'Week 1: interview customers and collect anonymized questions. Week 2: prepare a verified knowledge base and an offline evaluation. Week 3: run a small supervised pilot. Week 4: review resolution quality, escalations, customer feedback, and operating effort.',
      },
      {
        titleKey: 'What still needs evidence',
        bodyKey:
          'Who will pay, for which recurring problem, and at what budget? Confirm the target region, data requirements, and acceptable failure rate with customers before committing to a launch.',
      },
    ],
    cautionKey:
      'Suggested pilot, not a revenue forecast. Customer interviews and pricing validation are still required.',
  },
}
