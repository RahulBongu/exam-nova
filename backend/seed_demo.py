"""Local-only deterministic demo data seeder for ExamNova UI v3.

Safety: refuses to run unless the configured database host is localhost or
127.0.0.1. Every seeded row carries an explicit demo marker so --clear removes
only demo data without touching any real office records.

Usage:
    python backend/seed_demo.py
    python backend/seed_demo.py --clear
"""

import argparse
import hashlib
import os
import random
import sys
from datetime import date, datetime, time, timedelta, timezone
from urllib.parse import urlparse

from pwdlib import PasswordHash
from sqlalchemy import text

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from database import engine  # noqa: E402

IST = timezone(timedelta(hours=5, minutes=30))
DEMO_EMAIL_SUFFIX = "@demo.examnova.local"
DEMO_USER_PREFIX = "demo_"
DEMO_REG_PREFIX = "24DM"
DEMO_EXAM_SUFFIX = " [Demo]"
DEMO_ROOM_PREFIX = "[Demo] "
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}

FIRST_NAMES = [
    "Aanya", "Rohan", "Kavya", "Vikram", "Meera", "Siddharth", "Divya", "Arjun",
    "Priya", "Nikhil", "Ananya", "Karthik", "Ishita", "Pranav", "Shreya", "Varun",
    "Neha", "Aditya", "Tanvi", "Rahul", "Sneha", "Akash", "Pooja", "Harsh",
    "Riya", "Manish", "Swati", "Kunal", "Bhavna", "Dev", "Sanya", "Gaurav",
    "Nandini", "Vivek", "Aditi", "Surya", "Kritika", "Rishabh", "Aishwarya", "Tejas",
]
LAST_NAMES = [
    "Rao", "Kulkarni", "Nair", "Joshi", "Iyer", "Patel", "Menon", "Verma",
    "Sharma", "Deshmukh", "Reddy", "Gupta", "Mehta", "Kapoor", "Bhat", "Pillai",
    "Hegde", "Choudhary", "Bansal", "Kaur", "Malhotra", "Sinha", "Das", "Bose",
    "Tiwari", "Pandey", "Mishra", "Saxena", "Chauhan", "Jain",
]

ROOM_SPECS = [
    (f"{DEMO_ROOM_PREFIX}Hall A-101", 30),
    (f"{DEMO_ROOM_PREFIX}Hall A-102", 30),
    (f"{DEMO_ROOM_PREFIX}Hall B-201", 24),
    (f"{DEMO_ROOM_PREFIX}Hall B-202", 24),
    (f"{DEMO_ROOM_PREFIX}Auditorium C-1", 30),
    (f"{DEMO_ROOM_PREFIX}Lab D-301", 20),
]

QUESTION_BANK = {
    "Data Structures": [
        ("What is the worst-case time complexity of binary search?", "O(n)", "O(log n)", "O(n log n)", "O(1)", "B"),
        ("Which structure follows last-in, first-out ordering?", "Queue", "Heap", "Stack", "Graph", "C"),
        ("Which traversal uses a queue for level-by-level binary tree visit?", "Preorder", "Inorder", "Postorder", "Level order", "D"),
        ("What is the load factor of a hash table?", "Keys divided by table size", "Table size divided by keys", "Total collisions", "Bucket depth", "A"),
        ("Which sort guarantees O(n log n) in worst case?", "Quick sort", "Merge sort", "Bubble sort", "Insertion sort", "B"),
        ("In a max-heap, where is the largest element stored?", "Rightmost leaf", "Root node", "Middle index", "Leftmost leaf", "B"),
        ("Which data structure detects cycles in BFS/DFS shortest path?", "Stack", "Priority queue", "Visited set", "Deque", "C"),
        ("What is the average lookup time in a balanced BST?", "O(1)", "O(log n)", "O(n)", "O(n^2)", "B"),
    ],
    "Operating Systems": [
        ("Which scheduling algorithm can cause starvation?", "Round Robin", "FIFO", "Shortest Job First", "Multilevel Queue", "C"),
        ("Which condition is NOT required for deadlock?", "Mutual exclusion", "Hold and wait", "Preemption", "Circular wait", "C"),
        ("What maps virtual addresses to physical frames?", "Page table", "Process control block", "Inode", "Ready queue", "A"),
        ("Thrashing occurs when a system spends most time:", "Executing user code", "Swapping pages", "Compiling", "Handling interrupts", "B"),
        ("Which IPC mechanism is fastest on a single host?", "Sockets", "Pipes", "Shared memory", "Files", "C"),
        ("A binary semaphore behaves like a:", "Mutex lock", "Pipe", "Timer", "Scheduler", "A"),
        ("What is a zombie process?", "Running daemon", "Terminated process awaiting wait()", "Blocked I/O task", "Kernel thread", "B"),
        ("Which algorithm approximates LRU with a reference bit?", "FIFO", "Clock", "Optimal", "Random", "B"),
    ],
    "Database Systems": [
        ("Which normal form removes transitive dependencies?", "1NF", "2NF", "3NF", "BCNF only", "C"),
        ("What does the A in ACID stand for?", "Availability", "Atomicity", "Accuracy", "Asynchrony", "B"),
        ("Which index structure is most common in relational DBs?", "B+ Tree", "Trie", "Skip list", "Stack", "A"),
        ("Which SQL clause filters aggregated groups?", "WHERE", "ORDER BY", "HAVING", "DISTINCT", "C"),
        ("A foreign key enforces:", "Domain integrity", "Referential integrity", "Concurrency", "Atomicity", "B"),
        ("Which isolation level prevents dirty reads?", "Read Uncommitted", "Read Committed", "None", "Snapshot Free", "B"),
        ("What eliminates partial dependencies on a composite key?", "1NF", "2NF", "3NF", "4NF", "B"),
        ("Which join returns unmatched rows from both tables?", "INNER", "LEFT", "RIGHT", "FULL OUTER", "D"),
    ],
    "Computer Networks": [
        ("Which layer handles IP addressing and routing?", "Data Link", "Network", "Transport", "Session", "B"),
        ("Which transport protocol guarantees ordered delivery?", "UDP", "ICMP", "TCP", "ARP", "C"),
        ("What protocol resolves IP addresses to MAC addresses?", "DNS", "DHCP", "ARP", "HTTP", "C"),
        ("Which port is default for HTTPS?", "80", "22", "443", "53", "C"),
        ("TCP three-way handshake uses:", "SYN, SYN-ACK, ACK", "ACK, FIN, RST", "SYN, FIN, ACK", "GET, OK, ACK", "A"),
        ("Subnet /24 provides how many usable IPv4 hosts?", "256", "254", "252", "128", "B"),
        ("Which DNS record maps a domain to an IPv4 address?", "MX", "TXT", "A", "CNAME", "C"),
        ("Congestion window grows linearly during:", "Slow start", "Congestion avoidance", "Handshake", "Teardown", "B"),
    ],
    "Engineering Mathematics": [
        ("The determinant of a singular matrix is:", "1", "-1", "0", "Undefined", "C"),
        ("Eigenvalues of a real symmetric matrix are always:", "Imaginary", "Real", "Zero", "Negative", "B"),
        ("What is the derivative of sin(x)?", "-cos(x)", "cos(x)", "tan(x)", "-sin(x)", "B"),
        ("Integral of 1/x dx equals:", "x^2/2 + C", "ln|x| + C", "-1/x^2 + C", "e^x + C", "B"),
        ("If P(A)=0.4 and P(B)=0.5 independent, P(A and B) is:", "0.9", "0.2", "0.1", "0.45", "B"),
        ("Rank of an n x n identity matrix is:", "0", "1", "n-1", "n", "D"),
        ("Laplace transform of 1 (t>=0) is:", "1/s^2", "1/s", "s", "e^-s", "B"),
        ("Trace of a square matrix equals the sum of its:", "Rows", "Determinants", "Eigenvalues", "Columns", "C"),
    ],
    "Algorithms": [
        ("Dijkstra's algorithm fails when edges have:", "Zero weights", "Negative weights", "Cycles", "Self-loops", "B"),
        ("Master theorem solves:", "Divide-and-conquer recurrences", "Linear programs", "Sorting lower bounds", "NP reductions", "A"),
        ("Minimum spanning tree with union-find is:", "Prim", "Kruskal", "Bellman-Ford", "Floyd-Warshall", "B"),
        ("Dynamic programming requires:", "Greedy choice", "Optimal substructure and overlapping subproblems", "Randomization", "Hashing", "B"),
        ("Knapsack 0/1 solved by DP takes time:", "O(n)", "O(nW)", "O(n log n)", "O(W)", "B"),
        ("Topological sort exists only for:", "Trees", "DAGs", "Bipartite graphs", "Complete graphs", "B"),
        ("Amortized cost of dynamic array append is:", "O(1)", "O(log n)", "O(n)", "O(n^2)", "A"),
        ("Which problem is NP-complete?", "Binary search", "Shortest path", "3-SAT", "MST", "C"),
    ],
}


def assert_local_database():
    url_env = os.getenv("DATABASE_URL", "").strip()
    if url_env:
        host = (urlparse(url_env).hostname or "").lower()
    else:
        host = (engine.url.host or os.getenv("DB_HOST", "")).strip().lower()
    if host not in LOCAL_HOSTS:
        raise RuntimeError(
            f"Refusing to run seed_demo.py against non-local database host '{host}'. "
            "Allowed hosts: localhost, 127.0.0.1."
        )


def clear_demo_data():
    with engine.begin() as conn:
        demo_exam_ids = [
            row[0]
            for row in conn.execute(
                text("SELECT exam_id FROM exams WHERE exam_name LIKE :p"),
                {"p": f"%{DEMO_EXAM_SUFFIX}"},
            ).fetchall()
        ]
        demo_student_ids = [
            row[0]
            for row in conn.execute(
                text("SELECT student_id FROM students WHERE register_number LIKE :p"),
                {"p": f"{DEMO_REG_PREFIX}%"},
            ).fetchall()
        ]
        demo_room_ids = [
            row[0]
            for row in conn.execute(
                text("SELECT room_id FROM rooms WHERE room_name LIKE :p"),
                {"p": f"{DEMO_ROOM_PREFIX}%"},
            ).fetchall()
        ]

        if demo_exam_ids:
            conn.execute(text("DELETE FROM answers WHERE attempt_id IN (SELECT attempt_id FROM exam_attempts WHERE exam_id IN :ids)").bindparams(ids=tuple(demo_exam_ids)))
            conn.execute(text("DELETE FROM exam_attempts WHERE exam_id IN :ids").bindparams(ids=tuple(demo_exam_ids)))
            conn.execute(text("DELETE FROM attendance WHERE exam_id IN :ids").bindparams(ids=tuple(demo_exam_ids)))
            conn.execute(text("DELETE FROM qr_credentials WHERE exam_id IN :ids").bindparams(ids=tuple(demo_exam_ids)))
            conn.execute(text("DELETE FROM seating_assignments WHERE exam_id IN :ids").bindparams(ids=tuple(demo_exam_ids)))
            conn.execute(text("DELETE FROM exam_registrations WHERE exam_id IN :ids").bindparams(ids=tuple(demo_exam_ids)))
            conn.execute(text("DELETE FROM questions WHERE exam_id IN :ids").bindparams(ids=tuple(demo_exam_ids)))
            conn.execute(text("DELETE FROM exams WHERE exam_id IN :ids").bindparams(ids=tuple(demo_exam_ids)))

        if demo_student_ids:
            conn.execute(text("DELETE FROM users WHERE student_id IN :ids").bindparams(ids=tuple(demo_student_ids)))
            conn.execute(text("DELETE FROM students WHERE student_id IN :ids").bindparams(ids=tuple(demo_student_ids)))

        conn.execute(text("DELETE FROM users WHERE username LIKE :p"), {"p": f"{DEMO_USER_PREFIX}%"})

        if demo_room_ids:
            conn.execute(text("DELETE FROM seats WHERE room_id IN :ids").bindparams(ids=tuple(demo_room_ids)))
            conn.execute(text("DELETE FROM rooms WHERE room_id IN :ids").bindparams(ids=tuple(demo_room_ids)))

    print("Cleared demo data.")


def seed_demo_data():
    rng = random.Random(42)
    today = datetime.now(IST).date()
    ph = PasswordHash.recommended()
    # Reuse a single Argon2 hash for local-only demo student accounts so seeding stays fast.
    demo_pw_hash = ph.hash("DemoStudent@2026")

    # Clean previous demo run so seeding is idempotent.
    clear_demo_data()

    student_ids = []
    student_ability = {}
    room_ids = []
    seats_by_room = {}

    with engine.begin() as conn:
        # 1. Rooms & seats (6 rooms, 158 seats)
        for rname, cap in ROOM_SPECS:
            conn.execute(
                text("INSERT INTO rooms (room_name, capacity) VALUES (:n, :c)"),
                {"n": rname, "c": cap},
            )
            rid = conn.execute(text("SELECT LAST_INSERT_ID()")).scalar()
            room_ids.append((rid, rname, cap))
            seats_by_room[rid] = []
            for num in range(1, cap + 1):
                conn.execute(
                    text("INSERT INTO seats (room_id, seat_number) VALUES (:r, :s)"),
                    {"r": rid, "s": str(num)},
                )
                seat_id = conn.execute(text("SELECT LAST_INSERT_ID()")).scalar()
                seats_by_room[rid].append((seat_id, num))

        # 2. Students & student accounts (120 students)
        for idx in range(1, 121):
            fname = FIRST_NAMES[(idx - 1) % len(FIRST_NAMES)]
            lname = LAST_NAMES[((idx - 1) * 7 + idx // len(FIRST_NAMES)) % len(LAST_NAMES)]
            reg = f"{DEMO_REG_PREFIX}{idx:03d}"
            full_name = f"{fname} {lname}"
            email = f"{fname.lower()}.{lname.lower()}.{idx:03d}{DEMO_EMAIL_SUFFIX}"
            created_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=rng.randint(15, 90))
            conn.execute(
                text(
                    "INSERT INTO students (register_number, full_name, email, created_at) "
                    "VALUES (:r, :n, :e, :c)"
                ),
                {"r": reg, "n": full_name, "e": email, "c": created_at},
            )
            sid = conn.execute(text("SELECT LAST_INSERT_ID()")).scalar()
            student_ids.append(sid)
            # Realistic bimodal/normal-ish ability distribution (some toppers, some at-risk)
            student_ability[sid] = min(0.97, max(0.20, rng.gauss(0.71, 0.16)))

            conn.execute(
                text(
                    "INSERT INTO users (username, password_hash, role, student_id, full_name, email, must_change_password) "
                    "VALUES (:u, :h, 'STUDENT', :sid, :fn, :em, 0)"
                ),
                {"u": f"{DEMO_USER_PREFIX}{reg.lower()}", "h": demo_pw_hash, "sid": sid, "fn": full_name, "em": email},
            )

        # 3. 12 Exams (6 OFFLINE, 6 ONLINE) across past 13 days, today, and upcoming 6 days
        exam_specs = [
            # Past OFFLINE (4)
            ("Engineering Mathematics I", "Engineering Mathematics", -12, "09:00:00", "11:30:00", "OFFLINE", 0, 110, True, True),
            ("Data Structures Lab Viva", "Data Structures", -9, "10:00:00", "12:00:00", "OFFLINE", 0, 96, True, True),
            ("Database Systems Midterm", "Database Systems", -6, "14:00:00", "16:30:00", "OFFLINE", 0, 108, True, True),
            ("Computer Networks Quiz Hall", "Computer Networks", -3, "09:30:00", "11:00:00", "OFFLINE", 0, 102, True, True),
            # Today OFFLINE (1) — live / filling hall
            ("Operating Systems Practical", "Operating Systems", 0, "09:00:00", "23:55:00", "OFFLINE", 0, 92, True, True),
            # Upcoming OFFLINE (1) — some students intentionally unassigned for Needs Attention
            ("Algorithms Final Theory", "Algorithms", 3, "09:30:00", "12:30:00", "OFFLINE", 0, 104, False, False),
            # Past ONLINE (4) — 3 published, 1 unpublished
            ("Data Structures Midterm", "Data Structures", -11, "10:00:00", "11:30:00", "ONLINE", 1, 112, False, False),
            ("Operating Systems Quiz", "Operating Systems", -8, "14:00:00", "15:00:00", "ONLINE", 1, 106, False, False),
            ("Database Systems Assessment", "Database Systems", -5, "11:00:00", "12:30:00", "ONLINE", 1, 108, False, False),
            ("Engineering Mathematics Quiz", "Engineering Mathematics", -2, "15:00:00", "16:00:00", "ONLINE", 0, 100, False, False),
            # Today ONLINE (1) — open all day so active IN_PROGRESS attempts are live
            ("Computer Networks Online Test", "Computer Networks", 0, "00:00:00", "23:59:00", "ONLINE", 0, 104, False, False),
            # Upcoming ONLINE (1)
            ("Algorithms Mock Test", "Algorithms", 4, "10:00:00", "11:30:00", "ONLINE", 0, 98, False, False),
        ]

        all_seats = [(rid, seat_id, num) for rid, _, _ in room_ids for seat_id, num in seats_by_room[rid]]
        created_exams = []

        for ename, subject, day_offset, st, et, mode, published, reg_count, do_seat, do_qr in exam_specs:
            edate = today + timedelta(days=day_offset)
            full_name = f"{ename}{DEMO_EXAM_SUFFIX}"
            conn.execute(
                text(
                    "INSERT INTO exams (exam_name, subject, exam_date, start_time, end_time, mode, results_published) "
                    "VALUES (:n, :s, :d, :st, :et, :m, :p)"
                ),
                {"n": full_name, "s": subject, "d": edate.isoformat(), "st": st, "et": et, "m": mode, "p": published},
            )
            eid = conn.execute(text("SELECT LAST_INSERT_ID()")).scalar()
            created_exams.append((eid, ename, subject, edate, day_offset, mode, published))

            enrolled = rng.sample(student_ids, reg_count)
            for sid in enrolled:
                reg_dt = datetime.combine(edate - timedelta(days=rng.randint(2, 10)), time(10, rng.randint(0, 59)))
                conn.execute(
                    text(
                        "INSERT INTO exam_registrations (exam_id, student_id, registered_at) "
                        "VALUES (:e, :s, :dt)"
                    ),
                    {"e": eid, "s": sid, "dt": reg_dt},
                )

            # OFFLINE: seating, QR, attendance
            if mode == "OFFLINE":
                if do_seat:
                    seated_list = enrolled
                else:
                    # Leave 18 students unassigned on the upcoming exam so Needs Attention is meaningful.
                    seated_list = enrolled[:-18]

                for seat_idx, sid in enumerate(seated_list):
                    rid, seat_id, _ = all_seats[seat_idx]
                    conn.execute(
                        text(
                            "INSERT INTO seating_assignments (exam_id, student_id, room_id, seat_id) "
                            "VALUES (:e, :s, :r, :seat)"
                        ),
                        {"e": eid, "s": sid, "r": rid, "seat": seat_id},
                    )
                    if do_qr and (day_offset < 0 or seat_idx < int(len(seated_list) * 0.9)):
                        tok_hash = hashlib.sha256(f"demo-qr-{eid}-{sid}".encode()).hexdigest()
                        conn.execute(
                            text(
                                "INSERT INTO qr_credentials (exam_id, student_id, token_hash, is_active) "
                                "VALUES (:e, :s, :h, 1)"
                            ),
                            {"e": eid, "s": sid, "h": tok_hash},
                        )

                if day_offset <= 0:
                    # Attendance rate ~82-93% for past exams, ~66% so far for today's live hall
                    target_present = 0.66 if day_offset == 0 else rng.uniform(0.80, 0.93)
                    for sid in seated_list:
                        present = rng.random() < target_present
                        status = "PRESENT" if present else "ABSENT"
                        method = "QR" if (present and rng.random() < 0.82) else "MANUAL"
                        check_dt = (
                            datetime.combine(edate, time(9, rng.randint(0, 55)))
                            if day_offset < 0
                            else datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=rng.randint(2, 95))
                        )
                        conn.execute(
                            text(
                                "INSERT INTO attendance (exam_id, student_id, checked_in_at, verification_method, attendance_status) "
                                "VALUES (:e, :s, :dt, :m, :st)"
                            ),
                            {"e": eid, "s": sid, "dt": check_dt, "m": method, "st": status},
                        )

            # ONLINE: questions, attempts, answers
            if mode == "ONLINE":
                bank = QUESTION_BANK[subject]
                qids = []
                for qt, oa, ob, oc, od, ans in bank:
                    conn.execute(
                        text(
                            "INSERT INTO questions (exam_id, question_text, option_a, option_b, option_c, option_d, correct_option, marks) "
                            "VALUES (:e, :q, :a, :b, :c, :d, :ans, 2)"
                        ),
                        {"e": eid, "q": qt, "a": oa, "b": ob, "c": oc, "d": od, "ans": ans},
                    )
                    qids.append((conn.execute(text("SELECT LAST_INSERT_ID()")).scalar(), ans))

                total_marks = len(qids) * 2
                if day_offset < 0:
                    # ~88% submitted attempts on past online exams
                    for sid in enrolled:
                        if rng.random() > 0.88:
                            continue
                        p_correct = min(0.98, max(0.15, student_ability[sid] + rng.gauss(0, 0.08)))
                        score = 0
                        started = datetime.combine(edate, time(4, rng.randint(30, 50)))  # ~10:00 IST in UTC
                        submitted = started + timedelta(minutes=rng.randint(22, 52))
                        conn.execute(
                            text(
                                "INSERT INTO exam_attempts (exam_id, student_id, started_at, submitted_at, status, score, total_marks) "
                                "VALUES (:e, :s, :sa, :sb, 'SUBMITTED', 0, :tm)"
                            ),
                            {"e": eid, "s": sid, "sa": started, "sb": submitted, "tm": total_marks},
                        )
                        aid = conn.execute(text("SELECT LAST_INSERT_ID()")).scalar()
                        for qid, correct_opt in qids:
                            if rng.random() < p_correct:
                                chosen = correct_opt
                                score += 2
                            else:
                                chosen = rng.choice([o for o in ("A", "B", "C", "D") if o != correct_opt])
                            conn.execute(
                                text("INSERT INTO answers (attempt_id, question_id, answer_text) VALUES (:a, :q, :t)"),
                                {"a": aid, "q": qid, "t": chosen},
                            )
                        conn.execute(
                            text("UPDATE exam_attempts SET score = :sc WHERE attempt_id = :a"),
                            {"sc": score, "a": aid},
                        )
                elif day_offset == 0:
                    # Today's live online exam: 26 submitted + 14 IN_PROGRESS right now
                    now_utc = datetime.now(timezone.utc).replace(tzinfo=None)
                    for idx_s, sid in enumerate(enrolled[:40]):
                        if idx_s < 26:
                            p_correct = min(0.98, max(0.18, student_ability[sid] + rng.gauss(0, 0.08)))
                            score = 0
                            started = now_utc - timedelta(minutes=rng.randint(45, 160))
                            submitted = started + timedelta(minutes=rng.randint(18, 38))
                            conn.execute(
                                text(
                                    "INSERT INTO exam_attempts (exam_id, student_id, started_at, submitted_at, status, score, total_marks) "
                                    "VALUES (:e, :s, :sa, :sb, 'SUBMITTED', 0, :tm)"
                                ),
                                {"e": eid, "s": sid, "sa": started, "sb": submitted, "tm": total_marks},
                            )
                            aid = conn.execute(text("SELECT LAST_INSERT_ID()")).scalar()
                            for qid, correct_opt in qids:
                                if rng.random() < p_correct:
                                    chosen = correct_opt
                                    score += 2
                                else:
                                    chosen = rng.choice([o for o in ("A", "B", "C", "D") if o != correct_opt])
                                conn.execute(
                                    text("INSERT INTO answers (attempt_id, question_id, answer_text) VALUES (:a, :q, :t)"),
                                    {"a": aid, "q": qid, "t": chosen},
                                )
                            conn.execute(
                                text("UPDATE exam_attempts SET score = :sc WHERE attempt_id = :a"),
                                {"sc": score, "a": aid},
                            )
                        else:
                            started = now_utc - timedelta(minutes=rng.randint(6, 32))
                            conn.execute(
                                text(
                                    "INSERT INTO exam_attempts (exam_id, student_id, started_at, submitted_at, status, score, total_marks) "
                                    "VALUES (:e, :s, :sa, NULL, 'IN_PROGRESS', NULL, NULL)"
                                ),
                                {"e": eid, "s": sid, "sa": started},
                            )
                            aid = conn.execute(text("SELECT LAST_INSERT_ID()")).scalar()
                            done_count = rng.randint(2, len(qids) - 1)
                            for qid, correct_opt in qids[:done_count]:
                                chosen = correct_opt if rng.random() < 0.72 else rng.choice(["A", "B", "C", "D"])
                                conn.execute(
                                    text("INSERT INTO answers (attempt_id, question_id, answer_text) VALUES (:a, :q, :t)"),
                                    {"a": aid, "q": qid, "t": chosen},
                                )

    print(
        f"Seeded {len(student_ids)} demo students, {len(room_ids)} demo rooms "
        f"({len(all_seats)} seats), and {len(created_exams)} demo exams."
    )


def main():
    parser = argparse.ArgumentParser(description="Seed local-only ExamNova demo data.")
    parser.add_argument("--clear", action="store_true", help="Remove demo rows only.")
    args = parser.parse_args()

    assert_local_database()
    if args.clear:
        clear_demo_data()
    else:
        seed_demo_data()


if __name__ == "__main__":
    main()
