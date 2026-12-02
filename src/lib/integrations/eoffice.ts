import type { ExternalServiceConfig } from "../config";

export interface EOfficeFileMovement {
  eFileNumber: string;
  subject: string;
  departmentCode: string;
  currentDesk: string;
  receivedOn: string;
}

export interface EOfficeAdapter {
  getLastSyncTime(): Promise<string | null>;
  fetchFileMovements(): Promise<EOfficeFileMovement[]>;
}

export class MockEOfficeAdapter implements EOfficeAdapter {
  constructor(private readonly config: ExternalServiceConfig) {}

  async getLastSyncTime(): Promise<string | null> {
    void this.config;
    return new Date(Date.now() - 11 * 60 * 1000).toISOString();
  }

  async fetchFileMovements(): Promise<EOfficeFileMovement[]> {
    return [
      {
        eFileNumber: "FIN-BGT-2026-0104",
        subject: "Revised Supplementary Estimates Q3 FY 2026-27",
        departmentCode: "BUDGET",
        currentDesk: "Additional Secretary",
        receivedOn: "2026-11-19",
      },
      {
        eFileNumber: "FIN-TRS-2026-0218",
        subject: "District Treasury Reconciliation Proposal",
        departmentCode: "TREASURY",
        currentDesk: "Joint Secretary",
        receivedOn: "2026-11-21",
      },
    ];
  }
}

export class RealEOfficeAdapter implements EOfficeAdapter {
  constructor(private readonly config: ExternalServiceConfig) {}

  async getLastSyncTime(): Promise<string | null> {
    void this.config;
    throw new Error("not implemented");
  }

  async fetchFileMovements(): Promise<EOfficeFileMovement[]> {
    void this.config;
    throw new Error("not implemented");
  }
}
