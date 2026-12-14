import type { ValidationStage } from '@opendraft/schema';

/** A single validation finding. */
export interface Finding {
  level: 'error' | 'warning' | 'info';
  /** Stage or area that produced the finding (e.g. 'project'). */
  location: string;
  /** File or field path the finding refers to. */
  path: string;
  message: string;
  /** Stable registry code identifying the violation kind, e.g. "OD301". */
  code?: string;
  /** Validation stage that produced the finding. */
  stage?: ValidationStage;
}

/** Options for validateProject. */
export interface ValidateOptions {
  release?: boolean;
  offline?: boolean;
  protocol?: string;
  sourceRevision?: string;
  /** Restrict manuscript and RDF findings to this registered manuscript id. */
  manuscript?: string;
}
