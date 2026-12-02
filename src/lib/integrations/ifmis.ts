import type { ExternalServiceConfig } from "../config";

export interface IFMISBudgetSnapshot {
  fiscalYear: string;
  departmentCode: string;
  budgetEstimateCrores: number;
  releasedCrores: number;
  pendingBillsCount: number;
  asOfDate: string;
}

export interface IFMISAdapter {
  getLastSyncTime(): Promise<string | null>;
  fetchBudgetSnapshots(): Promise<IFMISBudgetSnapshot[]>;
}

export class MockIFMISAdapter implements IFMISAdapter {
  constructor(private readonly config: ExternalServiceConfig) {}

  async getLastSyncTime(): Promise<string | null> {
    void this.config;
    return new Date(Date.now() - 45 * 60 * 1000).toISOString();
  }

  async fetchBudgetSnapshots(): Promise<IFMISBudgetSnapshot[]> {
    return [
      {
        fiscalYear: "2026-27",
        departmentCode: "BUDGET",
        budgetEstimateCrores: 14250.0,
        releasedCrores: 8940.5,
        pendingBillsCount: 42,
        asOfDate: "2026-11-25",
      },
      {
        fiscalYear: "2026-27",
        departmentCode: "EXPENDITURE",
        budgetEstimateCrores: 9800.0,
        releasedCrores: 6120.25,
        pendingBillsCount: 27,
        asOfDate: "2026-11-25",
      },
    ];
  }
}

export class RealIFMISAdapter implements IFMISAdapter {
  constructor(private readonly config: ExternalServiceConfig) {}

  async getLastSyncTime(): Promise<string | null> {
    void this.config;
    throw new Error("not implemented");
  }

  async fetchBudgetSnapshots(): Promise<IFMISBudgetSnapshot[]> {
    void this.config;
    throw new Error("not implemented");
  }
}
