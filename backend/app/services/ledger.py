from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Account, LedgerEntry, Transaction


class LedgerError(Exception):
    def __init__(self, code: str, message: str, status_code: int = 409):
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


def commit_transfer(db: Session, tx: Transaction) -> tuple[int, int]:
    """
    Atomically debit sender and credit recipient using integer minor currency units.
    Enforces non-negative balance, uniqueness per transaction ledger entry, and total fund conservation.
    """
    if tx.sender_id == tx.recipient_id:
        raise LedgerError("SAME_ACCOUNT", "Sender and recipient accounts must differ.", 422)

    existing_entries = db.execute(
        select(func.count(LedgerEntry.id)).where(LedgerEntry.transaction_id == tx.id)
    ).scalar_one()
    if existing_entries > 0:
        raise LedgerError("DUPLICATE_LEDGER_COMMIT", "Transaction already has committed ledger entries.", 409)

    recipient = db.get(Account, tx.recipient_id)
    sender = db.get(Account, tx.sender_id)
    if sender is None or recipient is None:
        raise LedgerError("ACCOUNT_NOT_FOUND", "Sender or recipient account does not exist.", 404)

    debit_stmt = (
        update(Account)
        .where(Account.id == tx.sender_id, Account.balance_minor >= tx.amount_minor)
        .values(balance_minor=Account.balance_minor - tx.amount_minor)
    )
    debit_res = db.execute(debit_stmt)
    if debit_res.rowcount != 1:
        raise LedgerError(
            "INSUFFICIENT_FUNDS_OR_CONFLICT",
            "Insufficient available funds or concurrent balance conflict prevented debit.",
            409,
        )

    credit_stmt = (
        update(Account)
        .where(Account.id == tx.recipient_id)
        .values(balance_minor=Account.balance_minor + tx.amount_minor)
    )
    credit_res = db.execute(credit_stmt)
    if credit_res.rowcount != 1:
        raise LedgerError("CREDIT_FAILED", "Recipient account could not be credited.", 500)

    db.expire(sender)
    db.expire(recipient)
    updated_sender = db.get(Account, tx.sender_id)
    updated_recipient = db.get(Account, tx.recipient_id)

    try:
        db.add(
            LedgerEntry(
                transaction_id=tx.id,
                account_id=tx.sender_id,
                entry_type="DEBIT",
                amount_minor=tx.amount_minor,
                balance_after_minor=updated_sender.balance_minor,
            )
        )
        db.add(
            LedgerEntry(
                transaction_id=tx.id,
                account_id=tx.recipient_id,
                entry_type="CREDIT",
                amount_minor=tx.amount_minor,
                balance_after_minor=updated_recipient.balance_minor,
            )
        )
        db.flush()
    except IntegrityError as exc:
        raise LedgerError("DUPLICATE_LEDGER_COMMIT", "Unique ledger constraint prevented duplicate commit.", 409) from exc

    return updated_sender.balance_minor, updated_recipient.balance_minor


def get_total_system_funds_minor(db: Session) -> int:
    total = db.execute(select(func.coalesce(func.sum(Account.balance_minor), 0))).scalar_one()
    return int(total)
