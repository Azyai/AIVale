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
import type { BusinessArea } from './navigation'

// Every value is an English i18n key; translate at render time.
export type BusinessCenterIntro = {
  headline: string
  description: string
  audience: string
  capabilities: readonly { title: string; description: string }[]
  steps: readonly { title: string; description: string }[]
  example: { title: string; description: string; result: string }
}

export const businessHallOverview = {
  headline: 'Give every business goal a clear path to delivery.',
  description:
    'The planned Business Hall connects task briefs, execution records, manual dispatch, human review and team requests in one dedicated space. Explore how each center would support the work from first request to final acceptance.',
} as const

export const businessCenterIntros: Record<BusinessArea, BusinessCenterIntro> = {
  tasks: {
    headline: 'Turn a request into a clear delivery brief.',
    description:
      'The task center is planned as the starting point for business work: describe the need, agree on the expected result and follow the delivery through human acceptance. It brings the brief and the outcome into the same context.',
    audience:
      'For request owners, delivery leads and the people responsible for acceptance.',
    capabilities: [
      {
        title: 'A complete task brief',
        description:
          'Bring the business question, background and required deliverables together so the person taking the task knows what matters.',
      },
      {
        title: 'Acceptance agreed up front',
        description:
          'Define the checks that a delivery must meet before work begins, including scope, format and the questions it must answer.',
      },
      {
        title: 'Delivery with a decision',
        description:
          'Keep the submitted result and the acceptance decision in context. A completed Agent run can support the delivery; a person decides whether it meets the brief.',
      },
    ],
    steps: [
      {
        title: 'Describe the business need',
        description:
          'Set out the goal, available context and the result you expect.',
      },
      {
        title: 'Agree on delivery requirements',
        description:
          'Clarify ownership and acceptance criteria before the task moves into delivery.',
      },
      {
        title: 'Review the submitted result',
        description:
          'Check the delivery against the brief and record whether it is accepted or needs revision.',
      },
    ],
    example: {
      title: 'A competitor research brief',
      description:
        'In this planning example, a product lead requests a comparison of three products, specifies the source requirements and asks for a recommendation with supporting reasons.',
      result:
        'A reviewable brief, a submitted comparison and an explicit acceptance decision.',
    },
  },
  runs: {
    headline: 'See what ran, what happened and what came back.',
    description:
      'The run history center is planned to make execution understandable: connect a run to its input, follow its recorded progress and inspect the returned result. These records explain execution; business acceptance remains a separate human decision.',
    audience:
      'For task owners, operators and teammates investigating an execution result.',
    capabilities: [
      {
        title: 'Execution in context',
        description:
          'Understand which Agent or workflow was used and which input started the work.',
      },
      {
        title: 'A trace of recorded progress',
        description:
          'Follow the recorded states and events to locate where execution completed, paused or failed.',
      },
      {
        title: 'Results ready for inspection',
        description:
          'Inspect the returned output alongside its execution record before using it in a business delivery.',
      },
    ],
    steps: [
      {
        title: 'Find the relevant execution',
        description:
          'Start from the task context and locate the Agent or workflow run you need to inspect.',
      },
      {
        title: 'Read the execution trail',
        description:
          'Review the input, recorded progress and any reported interruption.',
      },
      {
        title: 'Check the output in context',
        description:
          'Use the result as evidence for review, without treating a successful run as accepted delivery.',
      },
    ],
    example: {
      title: 'Understand an incomplete summary',
      description:
        'In this planning example, an operator checks the input and execution trail of a summary workflow to understand why its returned text does not cover the full request.',
      result:
        'A traceable output and a clearer basis for deciding what to revise or run again.',
    },
  },
  dispatch: {
    headline: 'Match the work with a published capability.',
    description:
      'The dispatch console is planned around deliberate manual starts: choose a published Agent or workflow, prepare the task input and confirm execution. Timed schedules and Webhook triggers are outside this preview.',
    audience:
      'For operators and business users who know the task they want to start.',
    capabilities: [
      {
        title: 'Choose a published starting point',
        description:
          'Match the task with an available published Agent or workflow in the intended workspace.',
      },
      {
        title: 'Prepare the right input',
        description:
          'Provide the question, source material and expected output before starting execution.',
      },
      {
        title: 'Start with an explicit decision',
        description:
          'A person confirms the start. The resulting execution belongs in run history for progress and result inspection.',
      },
    ],
    steps: [
      {
        title: 'Select the Agent or workflow',
        description:
          'Choose a published capability suited to the business question.',
      },
      {
        title: 'Review the task input',
        description:
          'Check the source material, request and expected result together.',
      },
      {
        title: 'Confirm and follow the run',
        description:
          'Start manually, then follow the execution record for the returned output.',
      },
    ],
    example: {
      title: 'Prepare a weekly report on demand',
      description:
        'In this planning example, a team member selects a published reporting workflow, supplies the current notes and manually starts the report when the material is ready.',
      result:
        'One intentionally started execution with a result to review in run history.',
    },
  },
  approvals: {
    headline: 'Keep a person at the decision point.',
    description:
      'The approval center is planned around workflow human-review points. The person who started the workflow would inspect the submitted content and choose whether to continue or stop. This does not authorize Agents to approve their own work or external tool actions.',
    audience:
      'For workflow initiators who need to review content before the next step.',
    capabilities: [
      {
        title: 'Content before the decision',
        description:
          'Read the content selected for the human-review node in the context of its workflow.',
      },
      {
        title: 'Approve to continue',
        description:
          'The workflow initiator explicitly approves the reviewed content before it passes to subsequent nodes.',
      },
      {
        title: 'Decline to stop the workflow',
        description:
          'A declined review stops the workflow, with the decision retained in its execution record.',
      },
    ],
    steps: [
      {
        title: 'Reach a human-review point',
        description:
          'The workflow presents the selected upstream content for its initiator to review.',
      },
      {
        title: 'Check facts and suitability',
        description:
          'Read the full content and decide whether it is suitable for the following steps.',
      },
      {
        title: 'Make a human decision',
        description:
          'Approve the content to continue, or decline it to stop the workflow.',
      },
    ],
    example: {
      title: 'Review an outline before expansion',
      description:
        'In this planning example, a workflow drafts a proposal outline and pauses for its initiator. The person reviews the direction before allowing the writing steps to continue.',
      result: 'A recorded human decision at a clear checkpoint in the work.',
    },
  },
  bounties: {
    headline: 'Bring the right teammate into the work.',
    description:
      'The team request board is planned for collaboration within an authorized team workspace: describe a need, invite colleagues with relevant expertise and agree on who will deliver it. It is an internal request board, with no external marketplace or payment settlement.',
    audience:
      'For team members seeking support and colleagues offering relevant expertise.',
    capabilities: [
      {
        title: 'A visible team request',
        description:
          'Explain the problem, the expertise needed and the expected delivery within the team workspace.',
      },
      {
        title: 'Expertise with clear ownership',
        description:
          'Let interested teammates express how they can help, then confirm one person responsible for delivery.',
      },
      {
        title: 'A shared delivery agreement',
        description:
          'Keep the request, submitted work and acceptance criteria connected so the requester can assess the result.',
      },
    ],
    steps: [
      {
        title: 'Share the internal request',
        description:
          'Describe the help needed and the expected result for authorized teammates.',
      },
      {
        title: 'Confirm a delivery owner',
        description:
          'Review colleagues who express interest and agree on who will take responsibility.',
      },
      {
        title: 'Review the team contribution',
        description:
          'Check the submitted work against the agreed criteria and record the acceptance decision.',
      },
    ],
    example: {
      title: 'Find a domain reviewer on the team',
      description:
        'In this planning example, an operations colleague requests a review of a customer guide. A teammate with product expertise volunteers, confirms the scope and submits suggested revisions.',
      result:
        'An internal collaboration with a named owner, useful revisions and a clear review outcome.',
    },
  },
}
