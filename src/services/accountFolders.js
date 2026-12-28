import cloudinary from "../config/cloudinary.js";
import Trade from "../models/Trade.js";
import TradingAccount from "../models/TradingAccount.js";

// =========================================================================
// ACCOUNT IMAGE FOLDERS
// Every trading account keeps its screenshots in its own Cloudinary folder:
//   trading-journal/accounts/<account-name>-<id>/{context,entries,reviews,no-trade-days}
// The path is stored on the account (imageFolder), so renaming the account
// doesn't split its images between two folders.
// Images uploaded before this existed stay where they are and keep working.
// =========================================================================

const ROOT = "trading-journal/accounts";
export const IMAGE_KINDS = ["context", "entries", "reviews", "no-trade-days"];

export function buildAccountFolder({ _id, name }) {
  const slug = String(name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
  // The end of the id keeps folders apart when two accounts (or two users) share a name
  return `${ROOT}/${slug || "account"}-${String(_id).slice(-6)}`;
}

// Creates the account's folders. Best effort: never rejects, because Cloudinary
// also creates a missing folder on the first upload.
export async function createAccountFolders(account) {
  try {
    for (const kind of IMAGE_KINDS) {
      await cloudinary.api.create_folder(`${account.imageFolder}/${kind}`);
    }
  } catch (err) {
    console.error("ACCOUNT FOLDERS: could not create", account.imageFolder, err?.message || err?.error?.message || err);
  }
}

// Folder for one kind of image. Accounts older than this feature get theirs here.
export async function accountImageFolder(account, kind) {
  let folder = account.imageFolder;
  if (!folder) {
    folder = buildAccountFolder(account);
    await TradingAccount.updateOne({ _id: account._id }, { $set: { imageFolder: folder } });
  }
  return `${folder}/${kind}`;
}

// Folder for a trade's image, from the account the trade belongs to (not the one
// selected in the app). null if the trade isn't the user's.
export async function tradeImageFolder(tradeId, userId, kind) {
  const trade = await Trade.findOne({ _id: tradeId, user: userId }).select("account").lean();
  if (!trade) return null;
  const account = await TradingAccount.findOne({ _id: trade.account, userId }).select("name imageFolder").lean();
  return account ? accountImageFolder(account, kind) : `trading-journal/${kind}`;
}

// Removes the folders of deleted accounts. Cloudinary refuses to delete a folder
// that still has images, so nothing is lost if one was left behind.
export async function deleteAccountFolders(accounts) {
  for (const { imageFolder } of accounts) {
    if (!imageFolder?.startsWith(`${ROOT}/`)) continue;
    try {
      await cloudinary.api.delete_folder(imageFolder);
    } catch (err) {
      console.error("ACCOUNT FOLDERS: could not delete", imageFolder, err?.message || err?.error?.message || err);
    }
  }
}
