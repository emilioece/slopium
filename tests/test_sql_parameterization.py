"""Fail the build if app SQL starts interpolating client values into statements."""

from __future__ import annotations

import ast
from pathlib import Path

APP_DIR = Path(__file__).resolve().parents[1] / "app"


def _sql_execute_calls(tree: ast.AST) -> list[ast.Call]:
    calls: list[ast.Call] = []
    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue
        func = node.func
        if isinstance(func, ast.Attribute) and func.attr == "execute":
            calls.append(node)
    return calls


def _looks_like_sql(arg: ast.AST) -> bool:
    if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
        head = arg.value.lstrip().upper()
        return head.startswith(
            ("SELECT", "INSERT", "UPDATE", "DELETE", "WITH", "CREATE", "ALTER", "DROP")
        )
    if isinstance(arg, ast.JoinedStr):  # f-string
        return True
    if isinstance(arg, ast.BinOp) and isinstance(arg.op, (ast.Add, ast.Mod)):
        return True
    return False


def test_app_sql_execute_calls_use_bound_parameters_not_interpolation():
    """Every conn.execute(SQL, ...) in app/ must keep values out of the SQL text."""
    offenders: list[str] = []
    for path in sorted(APP_DIR.glob("*.py")):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for call in _sql_execute_calls(tree):
            if not call.args:
                continue
            sql_arg = call.args[0]
            # f-strings / concat / % formatting of SQL text are banned
            if isinstance(sql_arg, ast.JoinedStr):
                offenders.append(f"{path.name}: f-string SQL at line {call.lineno}")
                continue
            if isinstance(sql_arg, ast.BinOp):
                offenders.append(f"{path.name}: concatenated SQL at line {call.lineno}")
                continue
            if isinstance(sql_arg, ast.Call):
                # e.g. sql.SQL(...).format(...) is ok for identifiers only; flag .format on strings
                if isinstance(sql_arg.func, ast.Attribute) and sql_arg.func.attr == "format":
                    offenders.append(f"{path.name}: str.format SQL at line {call.lineno}")
                    continue
            if _looks_like_sql(sql_arg) and len(call.args) == 1:
                # Parameterless SQL is fine (no client values). Anything with values needs %s + tuple.
                continue
            if _looks_like_sql(sql_arg) and len(call.args) >= 2:
                # Bound form: execute("... %s ...", (value,))
                continue
    assert offenders == [], "unsafe SQL construction:\n" + "\n".join(offenders)
