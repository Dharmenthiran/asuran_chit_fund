from __future__ import annotations

from datetime import date

from tests.conftest import login_headers


def test_role_based_access_and_id_tampering(test_env):
    client, _ = test_env
    admin_hdrs = login_headers(client, "admin", "AdminPass123!")
    m1_hdrs = login_headers(client, "member1", "MemberPass123!")
    m2_hdrs = login_headers(client, "member2", "MemberPass123!")

    # Admin creates a fund and assigns only member1 (id=1)
    fund_res = client.post(
        "/admin/funds",
        headers=admin_hdrs,
        json={
            "fund_code": "CF-AUTH-01",
            "name": "Auth Test Fund",
            "total_value": "100000.00",
            "member_limit": 10,
            "duration_months": 10,
            "start_date": "2026-01-01",
            "status": "ACTIVE",
            "installments": [
                {"month_number": 1, "installment_amount": "10000.00", "due_date": "2026-01-05"}
            ],
        },
    )
    assert fund_res.status_code == 201
    fund_id = fund_res.json()["id"]

    members = client.get("/admin/members", headers=admin_hdrs).json()
    m1_id = next(m["id"] for m in members if m["member_code"] == "MEM001")

    assign_res = client.post(
        f"/admin/funds/{fund_id}/members",
        headers=admin_hdrs,
        json={"member_id": m1_id},
    )
    assert assign_res.status_code == 201

    # Member cannot access admin endpoints
    assert client.get("/admin/dashboard", headers=m1_hdrs).status_code == 403
    assert client.get("/admin/members", headers=m1_hdrs).status_code == 403
    assert client.post("/admin/funds", headers=m1_hdrs, json={}).status_code == 403

    # Member 1 can access their assigned fund
    m1_fund = client.get(f"/member/funds/{fund_id}", headers=m1_hdrs)
    assert m1_fund.status_code == 200

    # Member 2 CANNOT access Member 1's fund by changing fund_id in URL
    m2_tamper = client.get(f"/member/funds/{fund_id}", headers=m2_hdrs)
    assert m2_tamper.status_code == 403

    m2_tamper_pay = client.get(f"/member/funds/{fund_id}/payments", headers=m2_hdrs)
    assert m2_tamper_pay.status_code == 403


def test_logout_revokes_token(test_env):
    client, _ = test_env
    hdrs = login_headers(client, "admin", "AdminPass123!")
    assert client.get("/auth/me", headers=hdrs).status_code == 200

    logout_res = client.post("/auth/logout", headers=hdrs)
    assert logout_res.status_code == 200

    # Reusing token after logout must fail
    assert client.get("/auth/me", headers=hdrs).status_code == 401

