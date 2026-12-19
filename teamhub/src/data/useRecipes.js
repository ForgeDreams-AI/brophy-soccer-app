// Recipes and their categories, moved out of TeamHubRoles.jsx.
import { useMemo } from "react";
import { addDoc, collection, deleteDoc, doc, orderBy, serverTimestamp, updateDoc, writeBatch } from "firebase/firestore";
import { db } from "../firebase";
import { useCollection } from "../hooks/useCollection";

export function useRecipes({ noData }) {
  const recipeDocs = useCollection(noData ? null : ("recipes"), orderBy("createdAt", "desc"));
  const recipes = recipeDocs; // already shaped {id, name, cat, cal, p, c, f, prep, createdAt}
  const addRecipe = (data) =>
    addDoc(collection(db, "recipes"), { ...data, createdAt: serverTimestamp() });
  const updateRecipe = (id, data) => updateDoc(doc(db, "recipes", id), data);
  const deleteRecipe = (id) => deleteDoc(doc(db, "recipes", id));
  // Firestore caps a batch at 500 writes, so large sheets go in chunks.
  const writeRecipes = async (rows) => {
    for (let i = 0; i < rows.length; i += 400) {
      const batch = writeBatch(db);
      rows.slice(i, i + 400).forEach((r) => batch.set(doc(collection(db, "recipes")), { ...r, createdAt: serverTimestamp() }));
      await batch.commit();
    }
  };
  const importRecipes = (rows) => writeRecipes(rows);

  const categoryDocs = useCollection(noData ? null : ("categories"), orderBy("name"));
  const categories = useMemo(() => categoryDocs.map((c) => c.name).filter(Boolean), [categoryDocs]);
  const addCategory = (name) =>
    addDoc(collection(db, "categories"), { name: name.trim() });
  // One-tap starter recipes — 20 whole-food recipes per meal category, filed by
  // food-type sub-category. De-dupes by name+category so it's safe to re-run and
  // never overwrites recipes you've already added.
  const seedRecipes = async () => {
    const { recipeSeedDocs } = await import("./recipeSeed");
    const key = (r) => `${(r.name || "").toLowerCase().trim()}|${(r.cat || "").toLowerCase().trim()}`;
    const have = new Set(recipes.map(key));
    const all = recipeSeedDocs();
    const fresh = all.filter((r) => !have.has(key(r)));
    if (fresh.length) await writeRecipes(fresh);
    return { added: fresh.length, skipped: all.length - fresh.length };
  };

  return { recipes, addRecipe, updateRecipe, deleteRecipe, importRecipes, categories, addCategory, seedRecipes };
}
