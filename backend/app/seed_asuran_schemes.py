from __future__ import annotations

from datetime import date
from decimal import Decimal

from sqlalchemy import select

from app.database import SessionLocal
from app.models import AuditLog, ChitFund, FundInstallment, User

# Schemes transcribed from the 9 Asuran Chits Private Limited schedule cards
ASURAN_SCHEMES = [
    {
        "fund_code": "ASURAN-30K-12M",
        "name": "Asuran 30,000 Chit (12 Months)",
        "total_value": Decimal("30000.00"),
        "member_limit": 12,
        "duration_months": 12,
        "rows": [
            (1, 2500, None, None), (2, 1800, 700, 19600), (3, 1900, 600, 20200),
            (4, 2000, 500, 20800), (5, 2100, 400, 21700), (6, 2175, 325, 22900),
            (7, 2250, 250, 24100), (8, 2325, 175, 25300), (9, 2375, 125, 26500),
            (10, 2425, 75, 27600), (11, 2475, 25, 28200), (12, 2500, None, 30000),
        ],
    },
    {
        "fund_code": "ASURAN-50K-10M",
        "name": "Asuran 50,000 Chit (10 Months)",
        "total_value": Decimal("50000.00"),
        "member_limit": 10,
        "duration_months": 10,
        "rows": [
            (1, 5000, None, None), (2, 4000, 1000, 35700), (3, 4100, 900, 36750),
            (4, 4200, 800, 37750), (5, 4300, 700, 38750), (6, 4450, 550, 39750),
            (7, 4600, 400, 42000), (8, 4750, 250, 44500), (9, 4900, 100, 47500),
            (10, 5000, None, 50000),
        ],
    },
    {
        "fund_code": "ASURAN-60K-12M",
        "name": "Asuran 60,000 Chit (12 Months)",
        "total_value": Decimal("60000.00"),
        "member_limit": 12,
        "duration_months": 12,
        "rows": [
            (1, 5000, None, None), (2, 3600, 1400, 39200), (3, 3800, 1200, 40400),
            (4, 4000, 1000, 41600), (5, 4200, 800, 43400), (6, 4350, 650, 45800),
            (7, 4500, 500, 48200), (8, 4650, 350, 50600), (9, 4750, 250, 53000),
            (10, 4850, 150, 55200), (11, 4950, 50, 56400), (12, 5000, None, 60000),
        ],
    },
    {
        "fund_code": "ASURAN-1L-10M",
        "name": "Asuran 1,00,000 Chit (10 Months)",
        "total_value": Decimal("100000.00"),
        "member_limit": 10,
        "duration_months": 10,
        "rows": [
            (1, 10000, None, None), (2, 8000, 2000, 71400), (3, 8200, 1800, 73500),
            (4, 8400, 1600, 75000), (5, 8600, 1400, 77000), (6, 8900, 1100, 79500),
            (7, 9200, 800, 84000), (8, 9500, 500, 89000), (9, 9800, 200, 95000),
            (10, 10000, None, 100000),
        ],
    },
    {
        "fund_code": "ASURAN-1L-16M",
        "name": "Asuran 1,00,000 Chit (16 Months)",
        "total_value": Decimal("100000.00"),
        "member_limit": 16,
        "duration_months": 16,
        "rows": [
            (1, 6250, None, None), (2, 4800, 1450, 70000), (3, 4900, 1350, 71000),
            (4, 5000, 1250, 72000), (5, 5100, 1150, 73000), (6, 5200, 1050, 74000),
            (7, 5300, 950, 75500), (8, 5400, 850, 77500), (9, 5500, 750, 80000),
            (10, 5600, 650, 82000), (11, 5700, 550, 85000), (12, 5800, 450, 88000),
            (13, 5900, 350, 91000), (14, 5950, 300, 94000), (15, 6000, 250, 98000),
            (16, 6250, None, 100000),
        ],
    },
    {
        "fund_code": "ASURAN-1.5L-15M",
        "name": "Asuran 1,50,000 Chit (15 Months)",
        "total_value": Decimal("150000.00"),
        "member_limit": 15,
        "duration_months": 15,
        "rows": [
            (1, 10000, None, None), (2, 7000, 3000, 93000), (3, 7300, 2700, 96000),
            (4, 7500, 2500, 99000), (5, 7900, 2100, 102000), (6, 8300, 1700, 105000),
            (7, 8700, 1300, 109000), (8, 9000, 1000, 114000), (9, 9300, 700, 119000),
            (10, 9500, 500, 125000), (11, 9600, 400, 131000), (12, 9700, 300, 137000),
            (13, 9800, 200, 142000), (14, 9900, 100, 146000), (15, 10000, None, 150000),
        ],
    },
    {
        "fund_code": "ASURAN-3L-15M",
        "name": "Asuran 3,00,000 Chit (15 Months)",
        "total_value": Decimal("300000.00"),
        "member_limit": 15,
        "duration_months": 15,
        "rows": [
            (1, 20000, None, None), (2, 14000, 6000, 186000), (3, 14600, 5400, 192000),
            (4, 15000, 5000, 198000), (5, 15800, 4200, 204000), (6, 16600, 3400, 210000),
            (7, 17400, 2600, 218000), (8, 18000, 2000, 228000), (9, 18600, 1400, 238000),
            (10, 19000, 1000, 250000), (11, 19200, 800, 262000), (12, 19400, 600, 274000),
            (13, 19600, 400, 284000), (14, 19800, 200, 292000), (15, 20000, None, 300000),
        ],
    },
    {
        "fund_code": "ASURAN-5L-16M",
        "name": "Asuran 5,00,000 Chit (16 Months)",
        "total_value": Decimal("500000.00"),
        "member_limit": 16,
        "duration_months": 16,
        "rows": [
            (1, 31250, None, None), (2, 22500, 8750, 320000), (3, 22800, 8450, 330000),
            (4, 23800, 7750, 340000), (5, 24800, 6450, 350000), (6, 25800, 5450, 360000),
            (7, 26800, 4450, 370000), (8, 27500, 3750, 385000), (9, 27900, 3350, 397000),
            (10, 28500, 2750, 415000), (11, 28900, 2350, 427000), (12, 29500, 1750, 440000),
            (13, 29900, 1350, 455000), (14, 30900, 350, 470000), (15, 31100, 150, 485000),
            (16, 31250, None, 500000),
        ],
    },
    {
        "fund_code": "ASURAN-6L-24M",
        "name": "Asuran 6,00,000 Chit (24 Months)",
        "total_value": Decimal("600000.00"),
        "member_limit": 24,
        "duration_months": 24,
        "rows": [
            (1, 25000, None, None), (2, 17400, 7600, 400000), (3, 17800, 7200, 409000),
            (4, 18200, 6800, 418000), (5, 18600, 6400, 427000), (6, 19000, 6000, 436000),
            (7, 19400, 5600, 445000), (8, 19800, 5200, 454000), (9, 20200, 4800, 463000),
            (10, 20600, 4400, 472000), (11, 21000, 4000, 481000), (12, 21400, 3600, 490000),
            (13, 21800, 3200, 499000), (14, 22200, 2800, 509000), (15, 22600, 2400, 518000),
            (16, 23000, 2000, 527000), (17, 23400, 1600, 536000), (18, 23800, 1200, 545000),
            (19, 24200, 800, 554000), (20, 24300, 700, 563000), (21, 24400, 600, 572000),
            (22, 24600, 400, 581000), (23, 24800, 200, 590000), (24, 25000, None, 600000),
        ],
    },
    {
        "fund_code": "ASURAN-12L-24M",
        "name": "Asuran 12,00,000 Chit (24 Months)",
        "total_value": Decimal("1200000.00"),
        "member_limit": 24,
        "duration_months": 24,
        "rows": [
            (1, 50000, None, None), (2, 34800, 15200, 800000), (3, 35600, 14400, 818000),
            (4, 36400, 13600, 836000), (5, 37200, 12800, 854000), (6, 38000, 12000, 872000),
            (7, 38800, 11200, 890000), (8, 39600, 10400, 908000), (9, 40400, 9600, 926000),
            (10, 41200, 8800, 944000), (11, 42000, 8000, 962000), (12, 42800, 7200, 980000),
            (13, 43600, 6400, 998000), (14, 44400, 5600, 1018000), (15, 45800, 4800, 1036000),
            (16, 46000, 4000, 1054000), (17, 46800, 3200, 1072000), (18, 47600, 2400, 1090000),
            (19, 48400, 1600, 1108000), (20, 48600, 1400, 1126000), (21, 48800, 1200, 1144000),
            (22, 49200, 800, 1162000), (23, 49600, 400, 1180000), (24, 50000, None, 1200000),
        ],
    },
]


def main() -> None:
    with SessionLocal() as db:
        admin = db.scalar(select(User).where(User.role == "ADMIN"))
        actor_id = admin.id if admin else None
        created = 0
        for s in ASURAN_SCHEMES:
            if db.scalar(select(ChitFund).where(ChitFund.fund_code == s["fund_code"])):
                continue
            fund = ChitFund(
                fund_code=s["fund_code"],
                name=s["name"],
                total_value=s["total_value"],
                member_limit=s["member_limit"],
                duration_months=s["duration_months"],
                start_date=date(2026, 1, 1),
                status="ACTIVE",
                description="Asuran Chits Private Limited schedule",
            )
            db.add(fund)
            db.flush()
            for m_num, inst_amt, disc_amt, prize_amt in s["rows"]:
                db.add(
                    FundInstallment(
                        fund_id=fund.id,
                        month_number=m_num,
                        installment_amount=Decimal(inst_amt),
                        discount_amount=Decimal(disc_amt) if disc_amt is not None else None,
                        prize_amount=Decimal(prize_amt) if prize_amt is not None else None,
                    )
                )
            db.add(
                AuditLog(
                    actor_user_id=actor_id,
                    action="FUND_SEEDED_FROM_SCHEDULE",
                    entity_type="ChitFund",
                    entity_id=str(fund.id),
                    after_data={"fund_code": fund.fund_code, "rows": len(s["rows"])},
                )
            )
            created += 1
        db.commit()
        print(f"Seeded {created} Asuran Chit Fund schemes.")


if __name__ == "__main__":
    main()

