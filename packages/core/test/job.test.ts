import { describe, expect, it } from 'vitest';
import { canTransition, isProcessingState, TARGET_DURATION } from '../src/domain/job';

describe('job state machine', () => {
  it('allows only the M1 pipeline and review transitions', () => {
    expect(canTransition('ingesting', 'transcribing')).toBe(true);
    expect(canTransition('transcribing', 'planning')).toBe(true);
    expect(canTransition('planning', 'rendering')).toBe(true);
    expect(canTransition('rendering', 'awaiting_video_review')).toBe(true);
    expect(canTransition('awaiting_video_review', 'generating_metadata')).toBe(true);
    expect(canTransition('awaiting_video_review', 'planning')).toBe(true);
    expect(canTransition('generating_metadata', 'awaiting_metadata_review')).toBe(true);
    expect(canTransition('awaiting_metadata_review', 'generating_metadata')).toBe(true);
    expect(canTransition('awaiting_metadata_review', 'awaiting_upload_approval')).toBe(true);
    expect(canTransition('awaiting_upload_approval', 'completed')).toBe(true);
    expect(canTransition('cancelled', 'planning')).toBe(false);
  });
  it('blocks skipping review gates', () => {
    expect(canTransition('rendering', 'completed')).toBe(false);
    expect(canTransition('awaiting_video_review', 'awaiting_upload_approval')).toBe(false);
    expect(canTransition('completed', 'planning')).toBe(false);
  });
  it('marks only worker-run states as processing', () => {
    expect(isProcessingState('planning')).toBe(true);
    expect(isProcessingState('awaiting_video_review')).toBe(false);
  });
  it('pins duration limits', () => {
    expect(TARGET_DURATION.short).toEqual({ min: 30, max: 90, default: 60 });
    expect(TARGET_DURATION.long).toEqual({ min: 300, max: 900, default: 600 });
  });
});
