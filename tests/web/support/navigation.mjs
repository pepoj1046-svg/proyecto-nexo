export async function navigate(page,label){
 // 11A: platform administration lives in the footer ("Administración general"), outside the main menu.
 const footer=page.getByRole('contentinfo').getByRole('link',{name:label,exact:true});
 if(await footer.count()){await footer.click();return;}
 const open=page.getByRole('button',{name:'Abrir navegación',exact:true});
 if(await open.isVisible())await open.click();
 await page.getByRole('navigation',{name:'Navegación principal'}).getByRole('link',{name:label,exact:true}).click();
}
