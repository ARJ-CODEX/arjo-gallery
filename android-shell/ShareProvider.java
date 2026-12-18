package io.github.arjcodex.arjogallery;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.provider.OpenableColumns;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import java.io.File;
import java.io.FileNotFoundException;
public class ShareProvider extends ContentProvider {
    public boolean onCreate(){ return true; }
    public ParcelFileDescriptor openFile(Uri uri,String mode) throws FileNotFoundException {
        String name=uri.getLastPathSegment();
        if(name==null||name.contains("/")||name.contains("..")) throw new FileNotFoundException();
        File f=new File(new File(getContext().getCacheDir(),"shared"),name);
        if(!f.isFile()) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(f,ParcelFileDescriptor.MODE_READ_ONLY);
    }
    public String getType(Uri uri){ String n=uri.getLastPathSegment(); if(n==null)return "*/*";
        String l=n.toLowerCase(); if(l.endsWith(".png"))return "image/png"; if(l.endsWith(".webp"))return "image/webp";
        if(l.endsWith(".json"))return "application/json"; return "image/jpeg"; }
    public Cursor query(Uri u,String[] p,String s,String[] a,String o){
        String name=u.getLastPathSegment();
        MatrixCursor cursor=new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE});
        if(name!=null && !name.contains("/") && !name.contains("..")){
            File f=new File(new File(getContext().getCacheDir(),"shared"),name);
            if(f.isFile()){
                String display=name;
                int dash=name.indexOf('-');
                if(dash>0 && name.substring(0,dash).matches("[0-9]+")) display=name.substring(dash+1);
                cursor.addRow(new Object[]{display,f.length()});
            }
        }
        return cursor;
    }
    public Uri insert(Uri u,ContentValues v){ return null; }
    public int delete(Uri u,String s,String[] a){ return 0; }
    public int update(Uri u,ContentValues v,String s,String[] a){ return 0; }
}
