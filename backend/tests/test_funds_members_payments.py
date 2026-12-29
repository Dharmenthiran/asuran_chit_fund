from __future__ import annotations

from tests.conftest import login_headers


def test_fund_member_limit_and_payment_lifecycle(test_env):
    client, _ = test_env
    admin_hdrs = login_headers(client, "admin", "AdminPass123!")
    m1_hdrs = login_headers(client, "member1", "MemberPass123!")

    # Create fund with member_limit = 1
    fund_res = client.post(
        "/admin/funds",
        headers=admin_hdrs,
        json={
            "fund_code": "CF-LIFE-01",
            "name": "Lifecycle Fund",
            "total_value": "50000.00",
            "member_limit": 1,
            "duration_months": 5,
            "start_date": "2026-01-01",
            "status": "ACTIVE",
            "installments": [
                {"month_number": 1, "installment_amount": "10000.00", "due_date": "2026-01-10"},
                {"month_number": 2, "installment_amount": "10000.00", "due_date": "2026-02-10"},
            ],
        },
    )
    assert fund_res.status_code == 201
    fund_id = fund_res.json()["id"]

    # Invalid schedule month > duration_months must fail
    bad_sched = client.put(
        f"/admin/funds/{fund_id}/installments",
        headers=admin_hdrs,
        json=[{"month_number": 6, "installment_amount": "10000.00"}],
    )
    assert bad_sched.status_code == 400

    members = client.get("/admin/members", headers=admin_hdrs).json()
    m1_id = next(m["id"] for m in members if m["member_code"] == "MEM001")
    m2_id = next(m["id"] for m in members if m["member_code"] == "MEM002")

    # Assign member 1 succeeds
    assert client.post(f"/admin/funds/{fund_id}/members", headers=admin_hdrs, json={"member_id": m1_id}).status_code == 201

    # Assign member 2 beyond member_limit=1 must fail
    over_limit = client.post(f"/admin/funds/{fund_id}/members", headers=admin_hdrs, json={"member_id": m2_id})
    assert over_limit.status_code == 409

    # Get installment 1 id
    fund_details = client.get(f"/admin/funds/{fund_id}", headers=admin_hdrs).json()
    inst1_id = fund_details["installments"][0]["id"]

    # Partial payment of 4000.00
    p1 = client.post(
        "/admin/payments",
        headers=admin_hdrs,
        json={
            "fund_id": fund_id,
            "member_id": m1_id,
            "installment_id": inst1_id,
            "payment_date": "2026-01-08",
            "amount": "4000.00",
            "payment_method": "UPI",
            "idempotency_key": "idem-key-1",
        },
    )
    assert p1.status_code == 201
    p1_id = p1.json()["id"]

    # Idempotency retry returns same payment without creating duplicate
    p1_retry = client.post(
        "/admin/payments",
        headers=admin_hdrs,
        json={
            "fund_id": fund_id,
            "member_id": m1_id,
            "installment_id": inst1_id,
            "payment_date": "2026-01-08",
            "amount": "4000.00",
            "payment_method": "UPI",
            "idempotency_key": "idem-key-1",
        },
    )
    assert p1_retry.status_code == 201
    assert p1_retry.json()["id"] == p1_id

    # Duplicate payment without idempotency key is rejected
    p1_dup = client.post(
        "/admin/payments",
        headers=admin_hdrs,
        json={
            "fund_id": fund_id,
            "member_id": m1_id,
            "installment_id": inst1_id,
            "payment_date": "2026-01-08",
            "amount": "4000.00",
            "payment_method": "UPI",
        },
    )
    assert p1_dup.status_code == 409

    # Member sees PARTIALLY_PAID status (4000 / 10000)
    m_view = client.get(f"/member/funds/{fund_id}", headers=m1_hdrs).json()
    assert m_view["installments"][0]["status"] == "PARTIALLY_PAID"
    assert m_view["summary"]["total_paid"] == "4000.00"

    # Remaining 6000.00 makes it PAID
    p2 = client.post(
        "/admin/payments",
        headers=admin_hdrs,
        json={
            "fund_id": fund_id,
            "member_id": m1_id,
            "installment_id": inst1_id,
            "payment_date": "2026-01-09",
            "amount": "6000.00",
            "payment_method": "CASH",
        },
    )
    assert p2.status_code == 201
    m_view2 = client.get(f"/member/funds/{fund_id}", headers=m1_hdrs).json()
    assert m_view2["installments"][0]["status"] == "PAID"
    assert m_view2["summary"]["total_paid"] == "10000.00"

    # Reverse p2: original record is preserved with REVERSED status and balance drops back to 4000.00
    rev = client.post(
        f"/admin/payments/{p2.json()['id']}/reverse",
        headers=admin_hdrs,
        json={"reason": "Entered wrong amount"},
    )
    assert rev.status_code == 200
    assert rev.json()["status"] == "REVERSED"

    m_view3 = client.get(f"/member/funds/{fund_id}", headers=m1_hdrs).json()
    assert m_view3["installments"][0]["status"] == "PARTIALLY_PAID"
    assert m_view3["summary"]["total_paid"] == "4000.00"
    assert len(m_view3["payments"]) == 2

    # Member with payments cannot be deleted (must preserve financial history)
    del_with_pay = client.delete(f"/admin/members/{m1_id}", headers=admin_hdrs)
    assert del_with_pay.status_code == 409

    # Create a new member assigned to fund_id? (limit is 1, so create a second fund)
    f2_res = client.post(
        "/admin/funds",
        headers=admin_hdrs,
        json={
            "fund_code": "CF-MULTI-02",
            "name": "Multi Fund 2",
            "total_value": "20000.00",
            "member_limit": 5,
            "duration_months": 2,
            "start_date": "2026-01-01",
            "status": "ACTIVE",
        },
    )
    assert f2_res.status_code == 201
    f2_id = f2_res.json()["id"]

    m3_res = client.post(
        "/admin/members",
        headers=admin_hdrs,
        json={
            "member_code": "MEM003",
            "full_name": "Member Three",
            "phone": "9876543212",
            "fund_ids": [f2_id],
        },
    )
    assert m3_res.status_code == 201
    m3_id = m3_res.json()["id"]
    assert len(m3_res.json()["assigned_funds"]) == 1

    # Edit member and clear funds, then delete (no payments exist -> allowed)
    upd_m3 = client.patch(
        f"/admin/members/{m3_id}",
        headers=admin_hdrs,
        json={"full_name": "Member Three Edited", "fund_ids": []},
    )
    assert upd_m3.status_code == 200
    assert upd_m3.json()["assigned_funds"] == []

    del_m3 = client.delete(f"/admin/members/{m3_id}", headers=admin_hdrs)
    assert del_m3.status_code == 200

