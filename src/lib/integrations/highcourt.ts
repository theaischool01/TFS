import type { ExternalServiceConfig } from "../config";

export interface HighCourtListingRecord {
  writNumber: string;
  bench: string;
  courtHall: string;
  status: string;
  hearingDate: string;
}

export interface HighCourtAdapter {
  getLastSyncTime(): Promise<string | null>;
  fetchCauseList(): Promise<HighCourtListingRecord[]>;
}

export class MockHighCourtAdapter implements HighCourtAdapter {
  constructor(private readonly config: ExternalServiceConfig) {}

  async getLastSyncTime(): Promise<string | null> {
    void this.config;
    return new Date(Date.now() - 32 * 60 * 1000).toISOString();
  }

  async fetchCauseList(): Promise<HighCourtListingRecord[]> {
    return [
      {
        writNumber: "WP No. 18422/2026",
        bench: "Division Bench I",
        courtHall: "Court Hall No. 2",
        status: "Hearing scheduled",
        hearingDate: "2026-11-26",
      },
      {
        writNumber: "WP No. 19205/2026",
        bench: "Single Judge Bench",
        courtHall: "Court Hall No. 14",
        status: "Compliance pending",
        hearingDate: "2026-11-29",
      },
    ];
  }
}

export class RealHighCourtAdapter implements HighCourtAdapter {
  constructor(private readonly config: ExternalServiceConfig) {}

  async getLastSyncTime(): Promise<string | null> {
    void this.config;
    throw new Error("not implemented");
  }

  async fetchCauseList(): Promise<HighCourtListingRecord[]> {
    void this.config;
    throw new Error("not implemented");
  }
}
