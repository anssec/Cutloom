import type { JobState } from '@video-workflow/core/domain';
import type { StepHandler } from '../runner';
import { createIngestStep } from './ingest';
import { createMetadataStep } from './metadata';
import { createPlanStep } from './plan';
import { createPrepareAssetsStep } from './prepareAssets';
import { createResearchStep } from './research';
import { createRenderStep } from './render';
import { createTranscribeStep } from './transcribe';
import type { StepDeps } from './types';

export type { StepDeps } from './types';

export function createSteps(deps: StepDeps): Partial<Record<JobState, StepHandler>> {
  return {
    ingesting: createIngestStep(deps),
    transcribing: createTranscribeStep(deps),
    researching: createResearchStep(deps),
    planning: createPlanStep(deps),
    preparing_assets: createPrepareAssetsStep(deps),
    rendering: createRenderStep(deps),
    generating_metadata: createMetadataStep(deps),
  };
}
