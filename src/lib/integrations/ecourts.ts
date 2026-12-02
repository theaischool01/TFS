import type { ExternalServiceConfig } from "../config";

export interface ECourtsCaseRecord {
  cnrNumber: string;
  caseNumber: string;
  courtName: string;
  stage: string;
  nextHearingDate: string;
}

export interface ECourtsAdapter {
  getLastSyncTime(): Promise<string | null>;
  fetchCaseUpdates(): Promise<ECourtsCaseRecord[]>;
}

export class MockECourtsAdapter implements ECourtsAdapter {
  constructor(private readonly config: ExternalServiceConfig) {}

  async getLastSyncTime(): Promise<string | null> {
    void this.config;
    return new Date(Date.now() - 18 * 60 * 1000).toISOString();
  }

  async fetchCaseUpdates(): Promise<ECourtsCaseRecord[]> {
    return [
      {
        cnrNumber: "TGHY01-004821-2026",
        caseNumber: "OS No. 412/2025",
        courtName: "City Civil Court No. III, Hyderabad",
        stage: "Hearing scheduled",
        nextHearingDate: "2026-11-28",
      },
      {
        cnrNumber: "TGHY01-005109-2026",
        caseNumber: "EP No. 119/2025",
        courtName: "Chief Judge Court, City Civil Court",
        stage: "Counter-affidavit due",
        nextHearingDate: "2026-12-03",
      },
    ];
  }
}

export class RealECourtsAdapter implements ECourtsAdapter {
  constructor(private readonly config: ExternalServiceConfig) {}

  async getLastSyncTime(): Promise<string | null> {
    void this.config;
    throw new Error("not implemented");
  }

  async fetchCaseUpdates(): Promise<ECourtsCaseRecord[]> {
    void this.config;
    throw new Error("not implemented");
  }
}
