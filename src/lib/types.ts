export type MeterType = "strom" | "gas" | "wasser" | "waerme";
export type ReadingStatus = "pending" | "submitted" | "expired";
export type RoundStatus = "active" | "completed";

export type Database = {
  public: {
    Tables: {
      pms: {
        Row: { id: string; email: string; created_at: string };
        Insert: { id: string; email: string; created_at?: string };
        Update: { email?: string };
        Relationships: [];
      };
      properties: {
        Row: {
          id: string;
          name: string;
          address: string;
          owner_pm_id: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          address: string;
          owner_pm_id: string;
          created_at?: string;
        };
        Update: { name?: string; address?: string };
        Relationships: [
          {
            foreignKeyName: "properties_owner_pm_id_fkey";
            columns: ["owner_pm_id"];
            isOneToOne: false;
            referencedRelation: "pms";
            referencedColumns: ["id"];
          }
        ];
      };
      units: {
        Row: {
          id: string;
          property_id: string;
          label: string;
          size_m2: number | null;
        };
        Insert: {
          id?: string;
          property_id: string;
          label: string;
          size_m2?: number | null;
        };
        Update: { label?: string; size_m2?: number | null };
        Relationships: [
          {
            foreignKeyName: "units_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          }
        ];
      };
      meters: {
        Row: {
          id: string;
          unit_id: string | null;
          property_id: string | null;
          type: MeterType;
          meter_number: string;
        };
        Insert: {
          id?: string;
          unit_id?: string | null;
          property_id?: string | null;
          type: MeterType;
          meter_number: string;
        };
        Update: { type?: MeterType; meter_number?: string };
        Relationships: [
          {
            foreignKeyName: "meters_unit_id_fkey";
            columns: ["unit_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "meters_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          }
        ];
      };
      reading_rounds: {
        Row: {
          id: string;
          property_id: string;
          created_at: string;
          status: RoundStatus;
        };
        Insert: {
          id?: string;
          property_id: string;
          created_at?: string;
          status?: RoundStatus;
        };
        Update: { status?: RoundStatus };
        Relationships: [
          {
            foreignKeyName: "reading_rounds_property_id_fkey";
            columns: ["property_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id"];
          }
        ];
      };
      readings: {
        Row: {
          id: string;
          meter_id: string;
          round_id: string;
          value: number | null;
          photo_url: string | null;
          submitted_at: string | null;
          token: string;
          token_expires_at: string;
          status: ReadingStatus;
        };
        Insert: {
          id?: string;
          meter_id: string;
          round_id: string;
          value?: number | null;
          photo_url?: string | null;
          submitted_at?: string | null;
          token?: string;
          token_expires_at?: string;
          status?: ReadingStatus;
        };
        Update: {
          value?: number | null;
          photo_url?: string | null;
          submitted_at?: string | null;
          token_expires_at?: string;
          status?: ReadingStatus;
        };
        Relationships: [
          {
            foreignKeyName: "readings_meter_id_fkey";
            columns: ["meter_id"];
            isOneToOne: false;
            referencedRelation: "meters";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "readings_round_id_fkey";
            columns: ["round_id"];
            isOneToOne: false;
            referencedRelation: "reading_rounds";
            referencedColumns: ["id"];
          }
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      [_ in never]: never;
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};
