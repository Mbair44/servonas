#!/usr/bin/env python3
"""Run Jira 183 against the explicitly authorized sandbox source and account."""
import argparse
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("--authorized-source", required=True, type=Path)
parser.add_argument("--run-authorized-test-payments", action="store_true")
parser.add_argument("--hosted-checkout", action="store_true")
parser.add_argument("--hosted-diagnostics", action="store_true")
parser.add_argument("--resume-paid-checkout", action="store_true")
parser.add_argument("--classification", action="store_true")
args = parser.parse_args()
values = {}
for line in args.authorized_source.open():
    match = re.match(r"^\s*(?:export\s+)?(STRIPE_SECRET_KEY|STRIPE_SERVONAS_BILLING_MODE)\s*=\s*(.*?)\s*$", line)
    if match:
        value = match.group(2)
        if len(value) > 1 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        values[match.group(1)] = value
key = values.get("STRIPE_SECRET_KEY", "")
if not re.fullmatch(r"sk_test_[A-Za-z0-9]+", key) or values.get("STRIPE_SERVONAS_BILLING_MODE") != "test":
    sys.exit("Test configuration required")

def get(path, account=None):
    headers = {"Authorization": "Bearer " + key}
    if account:
        headers["Stripe-Account"] = account
    request = urllib.request.Request("https://api.stripe.com" + path, headers=headers)
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)

try:
    if get("/v1/balance").get("livemode") is not False:
        sys.exit("Test mode required")
    platform = get("/v1/account").get("id")
    matches = []
    after = None
    for _ in range(100):
        page = get("/v1/accounts?limit=100" + ("&starting_after=" + after if after else ""))
        matches.extend(a for a in page.get("data", []) if a.get("id", "").endswith("k1V4SN"))
        if not page.get("has_more"):
            break
        after = page["data"][-1]["id"]
    else:
        sys.exit("Account pagination limit reached")
    if len(matches) != 1:
        sys.exit("Designated sandbox account not uniquely found")
    account = matches[0]
    aid = account["id"]
    if (aid == platform or not all(account.get(k) is True for k in
            ("charges_enabled", "payouts_enabled", "details_submitted"))
            or (account.get("capabilities") or {}).get("card_payments") != "active"
            or get("/v1/balance", aid).get("livemode") is not False):
        sys.exit("Designated account is not test-ready")
    if not args.run_authorized_test_payments:
        print("PASS: designated test account verified; no payments initiated")
        sys.exit(0)
    env = {k: os.environ[k] for k in ("PATH", "HOME", "PGBIN") if k in os.environ}
    env.update(JIRA183_STRIPE_TEST_SECRET_KEY=key, JIRA183_STRIPE_TEST_ACCOUNT_ID=aid,
               LC_ALL="C", LANG="C")
    if args.hosted_checkout:
        env["JIRA183_HOSTED_CHECKOUT"] = "true"
        if args.hosted_diagnostics:
            env["JIRA183_HOSTED_DIAGNOSTIC"] = "true"
        if args.resume_paid_checkout:
            env["JIRA183_HOSTED_RESUME"] = "true"
    command = ["node", "--import", "tsx", "scripts/jira183-stripe-classification.ts"] if args.classification else ["bash", "scripts/test-jira183-stripe-test-mode.sh"]
    result = subprocess.run(command, env=env,
                            capture_output=True, text=True, timeout=300)
    print("Isolated Stripe sandbox lifecycle exit:", result.returncode)
    for line in result.stderr.splitlines():
        if re.fullmatch(r'Hosted webhook retry (?:fee evidence pending|account claim mismatch|ledger reconciliation failed|processing failed)', line):
            print(line)
        if re.fullmatch(r'Hosted form diagnostics \[(?:"[A-Za-z0-9_:-]+"(?:,"[A-Za-z0-9_:-]+")*)?\]', line):
            print(line)
    if result.returncode == 0:
        print("PASS: Stripe sandbox classification" if args.classification else
              "PASS: hosted form diagnostics only" if args.hosted_diagnostics else
              "PASS: Stripe hosted Checkout and signed replay" if args.hosted_checkout
              else "PASS: Stripe decline, retirement and local payment replay")
    else:
        stage = re.search(r"Hosted acceptance failed at ([A-Za-z ]+) \(([A-Za-z]+)\)", result.stderr)
        print("FAIL: " + (stage.group(0) if stage else "isolated lifecycle failed"))
        detail = re.search(r"(?m)^(Local SQL failure(?: [0-9A-Z]{5})?|Automatic payment identity mismatch|Automatic payment amount mismatch|Automatic payment retirement is unverified|Decline evidence could not be preserved|Automatic failure reconciliation was not applied|Unexpected RPC)$", result.stderr)
        if detail:
            print(detail.group(0))
        for line in result.stderr.splitlines():
            if re.fullmatch(r'Hosted confirmation diagnostics \{"session":"(?:open|complete|expired|null)","payment":"(?:paid|unpaid|no_payment_required)","intent":"(?:none|requires_payment_method|requires_confirmation|requires_action|processing|succeeded|canceled|requires_capture)","invalid":\[(?:"[a-zA-Z0-9-]+"(?:,"[a-zA-Z0-9-]+")*)?\],"flags":\[(?:"[a-z]+"(?:,"[a-z]+")*)?\]\}', line):
                print(line)
            if re.fullmatch(r'Hosted submit diagnostics (?:[A-Za-z]+(?:\|[A-Za-z]+)*)?', line):
                print(line)
            if re.fullmatch(r'Hosted control diagnostics (?:[A-Za-z ]+(?:\|[A-Za-z ]+)*)?', line):
                print(line)
            if re.fullmatch(r'Hosted card diagnostics \{"fields":\[(?:"[A-Za-z-]+"(?:,"[A-Za-z-]+")*)?\],"words":\[(?:"[a-z]+"(?:,"[a-z]+")*)?\]\}', line):
                print(line)
            if re.fullmatch(r'Hosted network diagnostics (?:[a-z0-9.-]+ (?:net::ERR_[A-Z_]+|HTTP [0-9]{3})(?:,[a-z0-9.-]+ (?:net::ERR_[A-Z_]+|HTTP [0-9]{3}))*)?', line):
                print(line)
            if re.fullmatch(r'Hosted UI diagnostics \{"inputs":\d+,"frames":\d+,"recognized":\[(?:"[A-Za-z]+"(?:,"[A-Za-z]+")*)?\],"flags":\[(?:"[a-z ]+"(?:,"[a-z ]+")*)?\]\}', line):
                print(line)
            if re.fullmatch(r"(?:Checkout HTTP [0-9]{3} (?:Booking revision mismatch|Collection claim rejected|Booking lock rejected|Stripe session creation rejected|Checkout route rejected)|Bridge diagnostic (?:Local SQL failure(?: [0-9A-Z]{5})?|Local bridge error|Unexpected RPC|Invalid filter|Unsupported filter|Invalid limit|Invalid update|Unexpected update|Unscoped update))", line):
                print(line)
    sys.exit(result.returncode)
except urllib.error.HTTPError as error:
    sys.exit("Stripe test API HTTP " + str(error.code))
except Exception as error:
    sys.exit("Sandbox validation failed: " + type(error).__name__)
