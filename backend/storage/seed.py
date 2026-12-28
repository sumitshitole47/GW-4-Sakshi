"""
Synthetic initial seed data for Sakshi.
All records are 100% synthetic Indian civic government examples (zero real PII).
"""
from __future__ import annotations

import time
from typing import TYPE_CHECKING, Any, Dict, List

if TYPE_CHECKING:
    from .engine import SakshiEngine


def seed_initial_data(engine: "SakshiEngine") -> Dict[str, Any]:
    """Populate clean synthetic MH (8 records / 10 entries), KA (2 records), and 1 MH->KA anchor."""
    base_ts = int(time.time()) - 86400 * 30  # 30 days ago so live actions are strictly newer
    seeded_mh: List[str] = []
    seeded_ka: List[str] = []

    # 1. Land Extract 7-12/PUNE/2026/0042 (v1 -> v2 CORRECTED)
    engine.issue_record(
        dept="REV-LAND",
        record_id="7-12/PUNE/2026/0042",
        fields={
            "owner_name": "Aarav Deshmukh (Synthetic)",
            "survey_number": "142/2B",
            "village": "Baner, Haveli, Pune",
            "area_hectares": "0.85",
            "land_type": "Agricultural (Jirayat)",
            "mutation_entry": "ME-2026-1091",
            "citizen_ref": "DEMO-ID-MH-0042",
        },
        issued_at=base_ts + 100,
        is_demo_seeded=True,
    )
    engine.correct_record(
        dept="REV-LAND",
        record_id="7-12/PUNE/2026/0042",
        fields={
            "owner_name": "Aarav Deshmukh (Synthetic)",
            "survey_number": "142/2B",
            "village": "Baner, Haveli, Pune",
            "area_hectares": "0.92",
            "land_type": "Residential NA",
            "mutation_entry": "ME-2026-1188",
            "correction_note": "Area corrected per Taluka Land Survey re-measurement",
            "citizen_ref": "DEMO-ID-MH-0042",
        },
        issued_at=base_ts + 3600,
    )
    seeded_mh.append("7-12/PUNE/2026/0042")

    # 2. Land Extract 7-12/PUNE/2026/0107 (v1 ISSUED)
    engine.issue_record(
        dept="REV-LAND",
        record_id="7-12/PUNE/2026/0107",
        fields={
            "owner_name": "Meera Kulkarni (Synthetic)",
            "survey_number": "88/4A",
            "village": "Kothrud, Pune City",
            "area_hectares": "0.40",
            "land_type": "Residential Plot",
            "mutation_entry": "ME-2026-1204",
            "citizen_ref": "DEMO-ID-MH-0107",
        },
        issued_at=base_ts + 7200,
        is_demo_seeded=True,
    )
    seeded_mh.append("7-12/PUNE/2026/0107")

    # 3. Land Extract 7-12/HAVELI/2026/0881 (v1 -> v2 REVOKED)
    engine.issue_record(
        dept="REV-LAND",
        record_id="7-12/HAVELI/2026/0881",
        fields={
            "owner_name": "Rohan Patil (Synthetic)",
            "survey_number": "310/1C",
            "village": "Wagholi, Haveli, Pune",
            "area_hectares": "1.25",
            "land_type": "Agricultural (Bagayat)",
            "mutation_entry": "ME-2026-1350",
            "citizen_ref": "DEMO-ID-MH-0881",
        },
        issued_at=base_ts + 10800,
        is_demo_seeded=True,
    )
    engine.revoke_record(
        dept="REV-LAND",
        record_id="7-12/HAVELI/2026/0881",
        reason="Cancelled by Tehsildar Order #HAV/2026/91 due to duplicate mutation claim",
        issued_at=base_ts + 14400,
    )
    seeded_mh.append("7-12/HAVELI/2026/0881")

    # 4. RTI Reply RTI/MH/2026/0913
    engine.issue_record(
        dept="RTI-REPLY",
        record_id="RTI/MH/2026/0913",
        fields={
            "applicant_name": "Priya Joshi (Synthetic)",
            "public_authority": "Pune Municipal Water Dept",
            "subject": "Ward 14 pipeline repair expenditure FY 2025-26",
            "response_summary": "Sanctioned INR 42.5 Lakh; utilized INR 39.8 Lakh",
            "pio_officer": "PIO-Desk-04 (Synthetic)",
            "citizen_ref": "DEMO-ID-MH-0913",
        },
        issued_at=base_ts + 18000,
        is_demo_seeded=True,
    )
    seeded_mh.append("RTI/MH/2026/0913")

    # 5. RTI Reply RTI/MH/2026/1044
    engine.issue_record(
        dept="RTI-REPLY",
        record_id="RTI/MH/2026/1044",
        fields={
            "applicant_name": "Vikramaditya Pawar (Synthetic)",
            "public_authority": "District Transport Office Pune",
            "subject": "EV charging station NOC processing timelines",
            "response_summary": "Average turnaround 14 working days for 62 applications",
            "pio_officer": "PIO-Desk-11 (Synthetic)",
            "citizen_ref": "DEMO-ID-MH-1044",
        },
        issued_at=base_ts + 21600,
        is_demo_seeded=True,
    )
    seeded_mh.append("RTI/MH/2026/1044")

    # 6. Municipal Certificate CERT/PMC/2026/4410 (Caste/Domicile)
    engine.issue_record(
        dept="MUN-CERT",
        record_id="CERT/PMC/2026/4410",
        fields={
            "holder_name": "Ananya Gokhale (Synthetic)",
            "certificate_type": "Domicile & Nationality Certificate",
            "municipality": "Pune Municipal Corporation",
            "ward": "Ward 08 - Shivajinagar",
            "validity": "Lifetime",
            "citizen_ref": "DEMO-ID-MH-4410",
        },
        issued_at=base_ts + 25200,
        is_demo_seeded=True,
    )
    seeded_mh.append("CERT/PMC/2026/4410")

    # 7. Municipal Certificate CERT/PMC/2026/4411 (Birth)
    engine.issue_record(
        dept="MUN-CERT",
        record_id="CERT/PMC/2026/4411",
        fields={
            "child_name": "Kabir Sawant (Synthetic)",
            "certificate_type": "Birth Registration Certificate",
            "date_of_birth": "2026-01-08",
            "place_of_birth": "PMC Model Hospital (Synthetic)",
            "registration_number": "BR-PMC-2026-4411",
            "citizen_ref": "DEMO-ID-MH-4411",
        },
        issued_at=base_ts + 28800,
        is_demo_seeded=True,
    )
    seeded_mh.append("CERT/PMC/2026/4411")

    # 8. Public Tender Award TENDER/PWD/2026/772
    engine.issue_record(
        dept="TENDER-PWD",
        record_id="TENDER/PWD/2026/772",
        fields={
            "work_title": "Smart LED Streetlight Retrofit - Corridor B",
            "contractor": "Sahyadri Civic Infra LLP (Synthetic)",
            "award_amount_inr": "1,84,50,000",
            "bid_count": "6",
            "completion_months": "9",
            "issuing_division": "PWD Pune Division 2",
        },
        issued_at=base_ts + 32400,
        is_demo_seeded=True,
    )
    seeded_mh.append("TENDER/PWD/2026/772")

    # Karnataka Bhoomi Peer Log (2 synthetic records)
    engine.issue_record(
        dept="KA-BHOOMI",
        record_id="RTC/BLR/2026/1102",
        fields={
            "owner_name": "Kavya Rao (Synthetic)",
            "survey_number": "55/3",
            "hobli": "Yelahanka, Bengaluru Urban",
            "extent_acres": "1.10",
            "land_classification": "Dry Land",
            "citizen_ref": "DEMO-ID-KA-1102",
        },
        issued_at=base_ts + 36000,
        is_demo_seeded=True,
    )
    seeded_ka.append("RTC/BLR/2026/1102")

    engine.issue_record(
        dept="KA-BHOOMI",
        record_id="RTC/MYS/2026/2208",
        fields={
            "owner_name": "Siddharth Hegde (Synthetic)",
            "survey_number": "19/2A",
            "hobli": "Kasaba, Mysuru",
            "extent_acres": "2.40",
            "land_classification": "Irrigated Land",
            "citizen_ref": "DEMO-ID-KA-2208",
        },
        issued_at=base_ts + 39600,
        is_demo_seeded=True,
    )
    seeded_ka.append("RTC/MYS/2026/2208")

    # 1 Initial MH -> KA cross-state checkpoint anchor
    anchor_result = engine.anchor_federation(direction="mh_to_ka")

    return {
        "mh_records": seeded_mh,
        "ka_records": seeded_ka,
        "initial_anchor": anchor_result,
    }
